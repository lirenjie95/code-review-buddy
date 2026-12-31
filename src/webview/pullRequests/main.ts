import type { Stack } from "../../adapters/github";
import type { PullRequestSummary } from "../../core/model";
import { create } from "../dom";
import { ReviewList } from "../reviewList/reviewList";
import { createIcon, type Icon, iconOf } from "./icons";
import type { Content, Listing, ToExtension, ToWebview } from "./protocol";

declare function acquireVsCodeApi(): { postMessage(message: ToExtension): void };

const vscode = acquireVsCodeApi();
const list = new ReviewList(document.body, (message) => vscode.postMessage(message));
let listing: Listing | undefined;
let numberSign = "#";

window.addEventListener("message", ({ data }: MessageEvent<ToWebview>) => {
  if (data.type === "show") listing = data;
  else list.receive(data);
  list.redraw(() => document.body.replaceChildren(...(listing ? render(listing) : [])));
});
vscode.postMessage({ type: "ready" });

function render({ found, others, sign }: Listing): HTMLElement[] {
  numberSign = sign;
  const hasMore = found.kind === "list" && found.hasMore;
  const rows = [...renderFound(found), ...others.map((other) => renderPullRequest(other))];
  return hasMore ? [...rows, renderMore()] : rows;
}

function renderFound(content: Content): HTMLElement[] {
  switch (content.kind) {
    case "message":
      return [create("p", "", content.text)];
    case "stack":
      return renderStack(content.stack, content.wanted);
    case "list":
      return content.pullRequests.map((pullRequest) => renderPullRequest(pullRequest));
  }
}

function renderPullRequest(pullRequest: PullRequestSummary, position = ""): HTMLElement {
  const { number, title, additions, deletions, author } = pullRequest;
  const row = list.createRow(`${number}`);
  const counts = additions === undefined ? "" : `+${additions} −${deletions}`;
  const details = [position, counts, author?.login];
  row.title = `${numberSign}${number} ${title}`;
  row.append(
    createIcon(iconOf(pullRequest)),
    list.createMark(`${number}`),
    create("span", "title", create("span", "number", `${numberSign}${number}`), ` ${title}`),
    create("span", "details", details.filter(Boolean).join(" · ")),
  );
  return row;
}

/** Drawn like a stack: the last pull request on top, and what all of them build on below. */
function renderStack({ number, base, pullRequests }: Stack, wanted: number): HTMLElement[] {
  const merged = pullRequests.filter(({ state }) => state === "MERGED").length;
  const counts = [`${pullRequests.length} pull requests`, merged > 0 && `${merged} merged`];
  const layers = pullRequests.map((pullRequest, i) => {
    const row = renderPullRequest(pullRequest, `${i + 1}/${pullRequests.length}`);
    if (pullRequest.number === wanted) row.classList.add("wanted");
    return row;
  });
  return [
    renderHeading("stack", `Stack #${number}`, counts.filter(Boolean).join(" · ")),
    create("div", "layers", ...layers.reverse(), renderHeading("base", base, "base")),
  ];
}

/** Looks like a row, but there is nothing to open. */
function renderHeading(icon: Icon, title: string, details: string): HTMLElement {
  const texts = [create("span", "title", title), create("span", "details", details)];
  return create("div", "heading", createIcon(icon), ...texts);
}

function renderMore(): HTMLElement {
  const button = create("button", "more", "Load more");
  button.addEventListener("click", () => vscode.postMessage({ type: "more" }));
  return button;
}
