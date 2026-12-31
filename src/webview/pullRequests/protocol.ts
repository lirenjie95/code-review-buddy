import type { Stack } from "../../adapters/github";
import type { PullRequestSummary } from "../../core/model";
import type { FromReviewList, ToReviewList } from "../reviewList/protocol";

/** Messages between the list of pull requests and the extension. */
export type ToExtension = FromReviewList;

export type ToWebview = ToReviewList | ({ type: "show" } & Listing);

export interface Listing {
  found: Content;
  /** What the agent works on, or did since the last search, and was not found. */
  others: PullRequestSummary[];
  /** Stands before the number of a pull request: GitLab writes !1. */
  sign: string;
}

export type Content =
  | { kind: "list"; pullRequests: PullRequestSummary[]; hasMore: boolean }
  /** With the number that the user searched for, which is the one of the stack or of a part. */
  | { kind: "stack"; stack: Stack; wanted: number }
  | { kind: "message"; text: string };
