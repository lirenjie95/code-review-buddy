import type { Forge } from "../adapters/forge";
import type { GitRepo } from "../adapters/git";
import type { Change, PullRequestSummary, PullRequestVersion } from "../core/model";

/** Keeps values from one session to the next, like a `Memento` of VS Code. */
export interface Memory {
  get<T>(key: string, initial: T): T;
  /** The value can be read right away, and is written to disk some time later. */
  update(key: string, value: unknown): void;
}

/** The pull requests of a repository. Once loaded, they can also be read without their forge. */
export class PullRequests {
  private readonly key: string;

  constructor(
    private readonly repo: GitRepo,
    /** Tells where they come from. */
    readonly forge: () => Promise<Forge>,
    private readonly memory: Memory,
    /** Called with the reason when a change may not be the latest one. */
    private readonly onOutdated: (reason: Error) => void,
  ) {
    this.key = `pullRequests ${repo.root}`;
  }

  /** Those that were loaded before, newest first. */
  get loaded(): PullRequestSummary[] {
    // Keys that are numbers are always in ascending order.
    const versions = Object.values(this.versions).reverse();
    return versions.map(({ pullRequest }) => pullRequest);
  }

  /** Loads the latest version or, if that fails for any reason, the one that was loaded last. */
  async load(number: number): Promise<Change> {
    const forge = await this.forge();
    try {
      const latest = await forge.resolve(number);
      const change = await this.read(latest, forge);
      this.memory.update(this.key, { ...this.versions, [number]: latest });
      return change;
    } catch (error) {
      const known = this.versions[number];
      // Git may have deleted its commits, because no branch contains them.
      const change = known && (await this.read(known, forge).catch(() => undefined));
      if (!change) throw error;
      this.onOutdated(error as Error);
      return change;
    }
  }

  private get versions(): Record<number, PullRequestVersion> {
    return this.memory.get(this.key, {});
  }

  private async read(version: PullRequestVersion, { sign }: Forge): Promise<Change> {
    const { number, title } = version.pullRequest;
    return { ...version, title: `${sign}${number} ${title}`, files: await this.repo.diff(version) };
  }
}
