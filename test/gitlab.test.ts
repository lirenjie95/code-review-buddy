import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgeOf } from "../src/adapters/forge";
import { GitLab } from "../src/adapters/gitlab";
import * as processes from "../src/adapters/process";
import { describeChange } from "../src/review/prompt";
import { TempRepo } from "./support/tempRepo";

let temp: TempRepo;
let requests: string[];
beforeEach(() => {
  temp = new TempRepo();
  requests = [];
});
afterEach(() => {
  vi.restoreAllMocks();
  temp.dispose();
});

/** Answers every request of `glab`. */
function answer(response: (path: string) => unknown): void {
  const run = processes.run;
  vi.spyOn(processes, "run").mockImplementation(async (command, args, options) => {
    if (command !== "glab") return run(command, args, options);
    const path = args.at(-1)?.replace("projects/:fullpath/merge_requests", "") ?? "";
    requests.push(path);
    return JSON.stringify(response(path));
  });
}

const mergeRequest = (iid: number, state = "opened") => ({
  ...{ iid, title: `MR ${iid}`, author: { username: "ann" }, state, draft: iid === 1 },
  web_url: `https://gitlab.com/acme/tools/widgets/-/merge_requests/${iid}`,
});

describe("forgeOf", () => {
  it.each([
    [{ origin: "git@gitlab.com:acme/widgets.git" }, "merge request"],
    [{ origin: "https://gitlab.corp.example/acme/tools/widgets" }, "merge request"],
    [{ origin: "ssh://git@Git.example.com:2222/acme/widgets" }, "merge request"],
    [{ origin: "git@github.com:gitlab/widgets.git" }, "pull request"],
    [{ mirror: "git@gitlab.com:a/b", origin: "git@github.com:a/b" }, "pull request"],
    [{ origin: "git@github.com:me/b", upstream: "git@gitlab.com:a/b" }, "merge request"],
    [{ work: "git@gitlab.com:a/b" }, "merge request"],
    [{}, "pull request"],
  ])("tells for %j that it has a %s", async (remotes, noun) => {
    for (const [name, url] of Object.entries(remotes)) temp.git("remote", "add", name, url);
    expect((await forgeOf(temp.repo, ["git.example.com"])).noun).toBe(noun);
  });
});

describe("a GitLab server with a port", () => {
  it.each(["git.example.com:8443", "https://Git.example.com:8443/"])(
    "is asked as %s",
    async (own) => {
      temp.git("remote", "add", "origin", "ssh://git@git.example.com:2222/acme/tools/widgets.git");
      const run = vi.spyOn(processes, "run");
      const forge = await forgeOf(temp.repo, [own]);
      run.mockResolvedValue("[]");
      await forge.list("", 30);
      const [command, args, options] = run.mock.lastCall ?? [];
      expect(command).toBe("glab");
      expect(args?.[1]).toMatch(/^projects\/acme%2Ftools%2Fwidgets\/merge_requests\?/);
      expect(options?.env).toMatchObject({ GITLAB_HOST: "git.example.com:8443" });
    },
  );
});

describe("GitLab", () => {
  it("lists merge requests, also more than GitLab returns at once", async () => {
    answer((path) => {
      const page = Number(new URLSearchParams(path.slice(1)).get("page"));
      const length = page === 1 ? 100 : 40;
      return Array.from({ length }, (_, i) => mergeRequest((page - 1) * 100 + i + 1));
    });
    const found = await new GitLab(temp.repo).list("", 120);
    expect(found.map(({ number }) => number)).toEqual(Array.from({ length: 120 }, (_, i) => i + 1));
    expect(found.slice(0, 2)).toEqual([
      { number: 1, title: "MR 1", author: { login: "ann" }, state: "OPEN", isDraft: true },
      { number: 2, title: "MR 2", author: { login: "ann" }, state: "OPEN", isDraft: false },
    ]);
  });

  it.each([
    ["", { state: "opened" }],
    ["fix: a & b", { state: "opened", search: "fix: a & b" }],
    ["is:merged author:@me", { state: "merged", scope: "created_by_me" }],
    [
      "is:all login author:@ann page",
      { state: "all", author_username: "ann", search: "login page" },
    ],
    ['label:"needs review" is:open', { state: "opened", labels: "needs review" }],
  ])("understands the search %j", async (search, expected) => {
    answer(() => []);
    await new GitLab(temp.repo).list(search, 30);
    const query = Object.fromEntries(new URLSearchParams(requests[0]?.slice(1)));
    expect(query).toEqual({ ...expected, per_page: "30", page: "1" });
  });

  it("fetches the revisions of a merge request from the matching remote", async () => {
    temp.git("remote", "add", "fork", "git@gitlab.com:me/widgets.git");
    temp.git("remote", "add", "main", "git@gitlab.com:acme/tools/widgets.git");
    const fetch = vi.spyOn(temp.repo, "fetch").mockResolvedValue();
    answer(() => ({ ...mergeRequest(7, "merged"), diff_refs: { base_sha: "b", head_sha: "h" } }));
    const resolved = await new GitLab(temp.repo).resolve(7);
    const pullRequest = {
      ...{ number: 7, title: "MR 7", author: { login: "ann" } },
      ...{ state: "MERGED", isDraft: false },
    };
    expect(resolved).toEqual({ base: "b", head: "h", pullRequest });
    expect(requests).toEqual(["/7"]);
    expect(fetch).toHaveBeenCalledWith("main", ["b", "h"]);
  });

  it("finds a merge request by its number, whatever its state", async () => {
    const gitlab = new GitLab(temp.repo);
    answer(() => ({ ...mergeRequest(7, "closed"), author: null }));
    expect(await gitlab.find(7)).toMatchObject({ number: 7, state: "CLOSED", author: null });
    expect(requests).toEqual(["/7"]);
    vi.restoreAllMocks();
    answer(() => ({ message: "404 Not found" }));
    expect(await gitlab.find(8)).toBeUndefined();
  });

  it("leaves the warning of glab about its own options out of an error", async () => {
    const warning = "DEPRECATION WARNING: The environment variable NO_PROMPT has been deprecated.";
    vi.spyOn(processes, "run").mockRejectedValue(new Error(`${warning}\nglab: 404 Not found`));
    await expect(new GitLab(temp.repo).resolve(7)).rejects.toThrow(/^glab: 404 Not found$/);
  });

  it("reports what went wrong, even if glab does not fail", async () => {
    const gitlab = new GitLab(temp.repo);
    answer(() => ({ message: "404 Not found" }));
    await expect(gitlab.resolve(7)).rejects.toThrow("GitLab: 404 Not found");
    vi.restoreAllMocks();
    answer(() => ({ error: "state does not have a valid value" }));
    await expect(gitlab.list("is:draft", 30)).rejects.toThrow("state does not have a valid value");
    vi.restoreAllMocks();
    answer(() => ({ ...mergeRequest(7), diff_refs: null }));
    await expect(gitlab.resolve(7)).rejects.toThrow("has not prepared");
  });

  it("tells the agent where the merge request is", () => {
    const change = { title: "", base: "b", head: "h", files: [] };
    const target = { kind: "pullRequest", number: 7 } as const;
    expect(describeChange(target, change, "/repo", new GitLab(temp.repo))).toMatch(
      /^merge request !7\. It is on GitLab, so use glab instead of gh\.\n/,
    );
  });
});
