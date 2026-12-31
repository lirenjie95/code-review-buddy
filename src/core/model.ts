/** What the reviewer picked. A commit never changes; a pull request can receive new pushes. */
export type ReviewTarget =
  { kind: "commit"; sha: string } | { kind: "pullRequest"; number: number };

/** Identifies a target among those of its kind. */
export function idOf(target: ReviewTarget): string {
  return target.kind === "commit" ? target.sha : `${target.number}`;
}

/** The two trees being compared. */
export interface Revisions {
  base: string;
  head: string;
}

export interface LineRange {
  start: number;
  count: number;
}

export interface Hunk {
  /** Derived from the content, so it survives rebases and unrelated edits. */
  id: string;
  oldRange: LineRange;
  newRange: LineRange;
  header: string;
  lines: string[];
}

export type FileStatus = "A" | "C" | "D" | "M" | "R" | "T";

export interface FileChange {
  path: string;
  /** Path at the base revision. Differs from `path` for renames and copies. */
  oldPath: string;
  status: FileStatus;
  additions: number;
  deletions: number;
  binary: boolean;
  /** Git file mode and object id of the new version. */
  mode: string;
  blob: string;
  /** Object id of the old version. All zeros if there is none. */
  oldBlob: string;
  hunks: Hunk[];
}

export interface PullRequestSummary {
  number: number;
  title: string;
  /** Null if the account was deleted. */
  author: { login: string } | null;
  state: "OPEN" | "CLOSED" | "MERGED";
  isDraft: boolean;
  /** Not every forge tells them in a list. */
  additions?: number;
  deletions?: number;
}

/** What a pull request was when it was loaded. */
export interface PullRequestVersion extends Revisions {
  pullRequest: PullRequestSummary;
}

export interface Change extends Revisions {
  title: string;
  files: FileChange[];
  /** Where the change comes from, unless it is a commit. */
  pullRequest?: PullRequestSummary;
}

export interface Commit {
  sha: string;
  parents: string[];
  author: string;
  /** Unix seconds. */
  date: number;
  refs: string[];
  message: string;
}
