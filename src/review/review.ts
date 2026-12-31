import type { Forge } from "../adapters/forge";
import type { GitRepo } from "../adapters/git";
import {
  digest,
  type Explanations,
  findGap,
  type Gap,
  isEmpty,
  merge,
  mergePartial,
  restore,
  type Scope,
} from "../core/explanations";
import { type Change, type Hunk, idOf, type ReviewTarget } from "../core/model";
import { describeChange, explainPrompt, renderHunks } from "./prompt";
import type { PullRequests } from "./pullRequests";
import { Store } from "./store";
import { Subject, type SubjectContext, type SubjectRecord } from "./subject";

export interface ReviewContext extends SubjectContext {
  pullRequests: PullRequests;
}

export type ReviewContextFactory = (repo: GitRepo, onChange: () => void) => ReviewContext;

type StoreContext = Pick<ReviewContext, "repo" | "storage">;

type ReviewRecord = SubjectRecord & Explanations;

/** One commit or pull request under review, together with its explanations. */
export class Review extends Subject<ReviewRecord> {
  private updating: Promise<void> | undefined;

  private constructor(
    readonly target: ReviewTarget,
    /** Reads what the target is right now. */
    private readonly load: () => Promise<Change>,
    private current: Change,
    private readonly forge: Forge,
    context: ReviewContext,
    store: Store<ReviewRecord>,
    record: ReviewRecord,
  ) {
    super(context, store, record);
  }

  static async open(target: ReviewTarget, context: ReviewContext): Promise<Review> {
    const store = storeOf(target, context);
    const load = () => resolve(target, context);
    const [change, record] = await Promise.all([load(), store.load()]);
    const forge = await context.pullRequests.forge();
    const review = new Review(target, load, change, forge, context, store, {
      hunks: {},
      ...record,
    });
    await review.discussions.locate(change);
    return review;
  }

  /** Whether there are explanations or a guide from an earlier run, be they current or not. */
  static async isDone(target: ReviewTarget, context: StoreContext): Promise<boolean> {
    const record = await storeOf(target, context).load();
    return record?.overviewOf !== undefined || record?.guide !== undefined;
  }

  get change(): Change {
    return this.current;
  }

  get explanations(): Readonly<Explanations> {
    return this.record;
  }

  get gap(): Gap {
    return findGap(this.current.files, this.record, this.context.settings().scope);
  }

  /** Whether no run has completed yet, so there is nothing useful to show. */
  get isUnexplained(): boolean {
    return this.record.overviewOf === undefined;
  }

  /** Picks up new pushes if possible. Explanations of hunks that did not change stay valid. */
  update(): Promise<void> {
    this.updating ??= this.reload().finally(() => {
      this.updating = undefined;
    });
    return this.updating;
  }

  /** Explains whatever is missing or out of date. */
  explainGap(): Promise<void> {
    return this.enqueue(() => this.explain(this.gap, this.context.settings().scope));
  }

  explainHunk(hunk: Hunk): Promise<void> {
    return this.enqueue(() => this.explain({ hunks: [hunk], overview: false }, "all"));
  }

  /** Explains the change again, in a new conversation. */
  regenerate(): Promise<void> {
    return this.enqueue(async () => {
      const earlier = this.record;
      this.record = { ...earlier, hunks: {}, overview: undefined, overviewOf: undefined };
      this.session.conversation = undefined;
      try {
        await this.explain(this.gap, this.context.settings().scope);
      } finally {
        // The agent failed or was stopped.
        if (this.isUnexplained) {
          restore(this.record, earlier);
          await this.save();
        }
      }
    });
  }

  private async reload(): Promise<void> {
    const change = await this.load();
    await this.discussions.locate(change);
    this.current = change;
    this.context.onChange();
  }

  private async explain(gap: Gap, scope: Scope): Promise<void> {
    if (isEmpty(gap)) return;
    const { language, explainInstructions: instructions } = this.context.settings();
    const { files, head } = this.current;
    try {
      const answer = await this.session.ask({
        revision: head,
        hunks: renderHunks(files, gap),
        prompt: explainPrompt(this.describe(), gap, scope, { instructions, language }),
        onPartial: (partial) => {
          mergePartial(this.record, partial, gap);
          this.context.onChange();
        },
      });
      if (!answer) return;
      merge(this.record, answer, gap);
      if (gap.overview && answer.overview) this.record.overviewOf = digest(files);
    } finally {
      await this.save(); // Also keeps the notes of an interrupted run.
    }
  }

  protected describe(): string {
    return describeChange(this.target, this.current, this.repo.root, this.forge);
  }
}

function storeOf(target: ReviewTarget, { repo, storage }: StoreContext): Store<ReviewRecord> {
  const prefix = target.kind === "commit" ? "commit" : "pr";
  return new Store(storage, repo.root, `${prefix}-${idOf(target)}`);
}

async function resolve(
  target: ReviewTarget,
  { repo, pullRequests }: ReviewContext,
): Promise<Change> {
  if (target.kind === "pullRequest") return pullRequests.load(target.number);
  const commit = await repo.commit(target.sha);
  const revisions = await repo.commitRevisions(commit);
  const [subject = ""] = commit.message.split("\n");
  const title = `${commit.sha.slice(0, 8)} ${subject}`;
  return { title, ...revisions, files: await repo.diff(revisions) };
}
