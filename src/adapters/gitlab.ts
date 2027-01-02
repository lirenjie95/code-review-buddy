import type { PullRequestSummary, PullRequestVersion } from "../core/model";
import type { Forge } from "./forge";
import type { GitRepo } from "./git";
import { run } from "./process";
import { remoteFor } from "./remotes";

/** The most that GitLab returns at once. */
const PAGE_SIZE = 100;

interface MergeRequest {
  iid: number;
  title: string;
  web_url: string;
  state: string;
  draft?: boolean;
  /** Null if the account was deleted. */
  author: { username: string } | null;
  /** Missing or empty until GitLab has prepared a new merge request. */
  diff_refs?: { base_sha?: string; head_sha?: string } | null;
}

/** Parts of a search that are not text, written the way GitHub does. */
const QUALIFIERS: Record<string, (value: string) => Record<string, string>> = {
  is: (state) => ({ state: state === "open" ? "opened" : state }),
  author: (name) => person(name, "author_username", "created_by_me"),
  assignee: (name) => person(name, "assignee_username", "assigned_to_me"),
  reviewer: (name) => person(name, "reviewer_username", "reviews_for_me"),
  label: (labels) => ({ labels }),
};

/**
 * Reads merge requests through the user's own `glab` login. It calls the API, because older
 * versions of `glab mr` cannot print JSON.
 */
export class GitLab implements Forge {
  readonly noun = "merge request";
  readonly sign = "!";
  readonly searchHelp =
    "The number of a merge request, or text in the title or description. Also is:merged, is:closed, is:all, author:, assignee:, reviewer: and label:, for example: is:merged author:@me. Empty lists open ones.";
  readonly agentHint = "It is on GitLab, so use glab instead of gh.";

  constructor(
    private readonly repo: GitRepo,
    /** Only needed for a port, because `glab` does not find such a server by the remotes. */
    private readonly server?: { host: string; project: string },
  ) {}

  async list(search: string, limit: number): Promise<PullRequestSummary[]> {
    const pages = Array.from({ length: Math.ceil(limit / PAGE_SIZE) }, (_, i) => {
      const page = { per_page: `${Math.min(limit, PAGE_SIZE)}`, page: `${i + 1}` };
      return this.get<MergeRequest[]>(
        `?${new URLSearchParams({ ...parseSearch(search), ...page })}`,
      );
    });
    return (await Promise.all(pages)).flat().slice(0, limit).map(toSummary);
  }

  /** GitLab has no stacks. */
  async find(number: number): Promise<PullRequestSummary | undefined> {
    const found = await this.get<MergeRequest>(`/${number}`).catch(() => undefined);
    return found && toSummary(found);
  }

  async resolve(number: number): Promise<PullRequestVersion> {
    const mergeRequest = await this.get<MergeRequest>(`/${number}`);
    const { web_url, diff_refs } = mergeRequest;
    const { base_sha: base, head_sha: head } = diff_refs ?? {};
    if (!base || !head) {
      throw new Error("GitLab has not prepared the changes of this merge request. Try again soon.");
    }
    const repository = web_url.replace(/(\/-)?\/merge_requests\/\d+$/, "");
    await this.repo.fetch(await remoteFor(this.repo, repository), [base, head]);
    return { base, head, pullRequest: toSummary(mergeRequest) };
  }

  /** Unless told, `glab` finds the project, the host and the token by the remotes. */
  private async get<T extends object>(path: string): Promise<T> {
    const { host, project } = this.server ?? {};
    const id = project ? encodeURIComponent(project) : ":fullpath";
    const args = ["api", `projects/${id}/merge_requests${path}`];
    // As an option of `glab api`, a host must not have a port.
    // Older versions only know NO_PROMPT. Newer ones warn about it with every error.
    const env = { GLAB_NO_PROMPT: "1", NO_PROMPT: "1", ...(host && { GITLAB_HOST: host }) };
    const options = { cwd: this.repo.root, env };
    const output = await run("glab", args, options).catch((error: Error) => {
      throw new Error(error.message.replace(/^DEPRECATION WARNING:.*\n/gm, ""), { cause: error });
    });
    const response: T | Failure = JSON.parse(output);
    // Some versions exit successfully even if GitLab refused the request.
    if ("message" in response || "error" in response) {
      const { message, error } = response as Failure;
      const reason = message ?? error;
      throw new Error(`GitLab: ${typeof reason === "string" ? reason : JSON.stringify(reason)}`);
    }
    return response as T;
  }
}

function toSummary({ iid, title, author, state, draft }: MergeRequest): PullRequestSummary {
  return {
    ...{ number: iid, title, author: author && { login: author.username } },
    ...{ state: STATES[state] ?? "CLOSED", isDraft: draft ?? false },
  };
}

/** A locked one is being merged, but is not yet. */
const STATES: Record<string, PullRequestSummary["state"]> = {
  opened: "OPEN",
  locked: "OPEN",
  merged: "MERGED",
};

interface Failure {
  message?: unknown;
  error?: unknown;
}

/** Whatever is not a known qualifier is text to look for. */
function parseSearch(search: string): Record<string, string> {
  const query: Record<string, string> = { state: "opened" };
  const text = search.replace(/(\w+):("[^"]*"|\S+)/g, (part, name: string, value: string) => {
    const qualifier = Object.hasOwn(QUALIFIERS, name) ? QUALIFIERS[name] : undefined;
    if (!qualifier) return part;
    Object.assign(query, qualifier(value.replaceAll('"', "")));
    return "";
  });
  const words = text.trim().replace(/\s+/g, " ");
  return words ? { ...query, search: words } : query;
}

function person(name: string, parameter: string, scopeOfMe: string): Record<string, string> {
  return name === "@me" ? { scope: scopeOfMe } : { [parameter]: name.replace(/^@/, "") };
}
