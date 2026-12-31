import type { PullRequestSummary, PullRequestVersion } from "../core/model";
import type { GitRepo } from "./git";
import { GitHub, type Stack } from "./github";
import { GitLab } from "./gitlab";
import { locationOf } from "./remotes";

/** Where pull requests come from. GitLab calls them merge requests. */
export interface Forge {
  /** What a pull request is called, in lower case. */
  noun: string;
  /** Stands before the number of a pull request. */
  sign: string;
  /** Explains what can be searched for. */
  searchHelp: string;
  /** Tells the agent how to look things up. */
  agentHint?: string;
  /** The newest open pull requests, or those that match a search. */
  list(search: string, limit: number): Promise<PullRequestSummary[]>;
  /** The pull request with this number, or the stack that it names or belongs to. */
  find(number: number): Promise<PullRequestSummary | Stack | undefined>;
  /** Resolves the latest revisions of a pull request and makes them available locally. */
  resolve(number: number): Promise<PullRequestVersion>;
}

/** Decides by the remote that `gh` and `glab` prefer as well. GitHub unless it is on GitLab. */
export async function forgeOf(repo: GitRepo, gitlabHosts: string[]): Promise<Forge> {
  const remotes = await repo.remotes();
  const named = (wanted: string) => remotes.find(({ name }) => name === wanted);
  const remote = named("upstream") ?? named("origin") ?? remotes[0];
  const [host = ""] = locationOf(remote?.url ?? "").split("/");
  const isGitLab =
    host.includes("gitlab") || gitlabHosts.some((other) => other.trim().toLowerCase() === host);
  return isGitLab ? new GitLab(repo) : new GitHub(repo);
}
