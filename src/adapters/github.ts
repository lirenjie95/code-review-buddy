import type { PullRequestSummary, PullRequestVersion } from "../core/model";
import type { Forge } from "./forge";
import type { GitRepo } from "./git";
import { run } from "./process";
import { remoteFor } from "./remotes";

/** Pull requests that build on each other. */
export interface Stack {
  number: number;
  /** The branch that the first one targets. */
  base: string;
  /** Each one builds on the one before it. */
  pullRequests: PullRequestSummary[];
}

const SUMMARY_FIELDS = "number,title,author,state,isDraft,additions,deletions";

/** Returns whole stacks: GitHub limits them to 100 pull requests. */
const FIND_QUERY = `query ($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      ...summary
      stack {
        number
        baseRefName
        entries(first: 100) { nodes { position pullRequest { ...summary } } }
      }
    }
  }
}
fragment summary on PullRequest {
  number title author { login } state isDraft additions deletions
}`;

/** What the query returns for a pull request. */
type Found = PullRequestSummary & {
  stack: {
    number: number;
    baseRefName: string;
    entries: { nodes: { position: number; pullRequest: PullRequestSummary | null }[] };
  } | null;
};

/** Reads pull requests through the user's own `gh` login. */
export class GitHub implements Forge {
  readonly noun = "pull request";
  readonly sign = "#";
  readonly searchHelp =
    "The number of a pull request or a stack, or GitHub search syntax. Empty lists open ones.";

  constructor(private readonly repo: GitRepo) {}

  async list(search: string, limit: number): Promise<PullRequestSummary[]> {
    const filter = search ? ["--search", search] : [];
    const args = [...filter, "--limit", `${limit}`, "--json", SUMMARY_FIELDS];
    return JSON.parse(await this.gh("pr", "list", ...args));
  }

  /**
   * Finds the stack with this number or, because both share one sequence of numbers, the pull
   * request. If that belongs to a stack, returns the stack.
   */
  async find(number: number): Promise<PullRequestSummary | Stack | undefined> {
    const viewed = await this.view(number).catch(() => undefined);
    const found = viewed ?? (await this.viewBottom(number));
    if (!found) return this.viewAlone(number);
    const { stack, ...pullRequest } = found;
    if (!stack) return pullRequest;
    const entries = stack.entries.nodes.toSorted((a, b) => a.position - b.position);
    return {
      ...{ number: stack.number, base: stack.baseRefName },
      pullRequests: entries.flatMap((entry) => entry.pullRequest ?? []),
    };
  }

  async resolve(number: number): Promise<PullRequestVersion> {
    const fields = `${SUMMARY_FIELDS},url,baseRefOid,headRefOid`;
    const view = await this.gh("pr", "view", `${number}`, "--json", fields);
    const { url, baseRefOid, headRefOid, ...pullRequest } = JSON.parse(view);
    const repository = url.replace(/\/pull\/\d+$/, "");
    await this.repo.fetch(await remoteFor(this.repo, repository), [baseRefOid, headRefOid]);
    const base = await this.repo.mergeBase(baseRefOid, headRefOid);
    return { base, head: headRefOid, pullRequest };
  }

  private async view(number: number): Promise<Found | null> {
    const variables = ["-F", "owner={owner}", "-F", "name={repo}", "-F", `number=${number}`];
    const out = await this.gh("api", "graphql", ...variables, "-f", `query=${FIND_QUERY}`);
    return JSON.parse(out).data.repository.pullRequest;
  }

  /** The first pull request of a stack. Only the REST API can look up a stack by its number. */
  private async viewBottom(stack: number): Promise<Found | null> {
    const out = await this.gh("api", `repos/{owner}/{repo}/stacks/${stack}`).catch(() => "{}");
    const [bottom] = JSON.parse(out).pull_requests ?? [];
    return bottom ? this.view(bottom.number) : null;
  }

  /** For servers that do not know stacks and reject the queries above. */
  private async viewAlone(number: number): Promise<PullRequestSummary | undefined> {
    const args = ["pr", "view", `${number}`, "--json", SUMMARY_FIELDS];
    const out = await this.gh(...args).catch(() => undefined);
    return out && JSON.parse(out);
  }

  private gh(...args: string[]): Promise<string> {
    return run("gh", args, { cwd: this.repo.root });
  }
}
