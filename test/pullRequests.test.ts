import { afterEach, beforeEach, expect, it } from "vitest";
import { GitHub } from "../src/adapters/github";
import type { PullRequestVersion } from "../src/core/model";
import { type Memory, PullRequests } from "../src/review/pullRequests";
import { createMemory } from "./support/memory";
import { TempRepo } from "./support/tempRepo";

let temp: TempRepo;
let memory: Memory;
let versions: Map<number, PullRequestVersion>;
/** Why changes are not the latest ones. */
let warnings: string[];

beforeEach(() => {
  temp = new TempRepo();
  memory = createMemory();
  versions = new Map();
  warnings = [];
});
afterEach(() => temp.dispose());

/** As if VS Code was started again. GitHub only knows the pull requests that are in `versions`. */
function start(): PullRequests {
  const github = new GitHub(temp.repo);
  github.resolve = async (number) => {
    const version = versions.get(number);
    if (!version) throw new Error("error connecting to api.github.com");
    return version;
  };
  return new PullRequests(
    temp.repo,
    async () => github,
    memory,
    ({ message }) => warnings.push(message),
  );
}

/** Adds a commit to a pull request. */
function push(number: number, content: string): void {
  const base = versions.get(number)?.base ?? temp.commit("base", { "a.txt": "old\n" });
  const head = temp.commit("push", { "a.txt": content });
  const pullRequest = {
    ...{ number, title: "PR", author: { login: "me" }, state: "OPEN" as const, isDraft: false },
    ...{ additions: 1, deletions: 1 },
  };
  versions.set(number, { base, head, pullRequest });
}

it("loads what was loaded last when GitHub cannot be reached", async () => {
  push(7, "one\n");
  await start().load(7);
  push(7, "two\n");
  const latest = await start().load(7);
  expect(latest).toMatchObject({ title: "#7 PR", files: [{ path: "a.txt" }] });
  expect(warnings).toEqual([]);

  versions.clear();
  expect(await start().load(7)).toEqual(latest);
  expect(warnings).toEqual(["error connecting to api.github.com"]);
});

it("fails without a warning when there is nothing to fall back to", async () => {
  await expect(start().load(7)).rejects.toThrow("error connecting");
  push(7, "one\n");
  await start().load(7);
  versions.clear();
  temp.git("reset", "--hard", "HEAD~1");
  temp.git("reflog", "expire", "--expire=now", "--all");
  temp.git("gc", "--prune=now");
  await expect(start().load(7)).rejects.toThrow("error connecting");
  expect(warnings).toEqual([]);
});

it("lists what was loaded before, newest first", async () => {
  expect(start().loaded).toEqual([]);
  for (const number of [9, 12, 10]) {
    push(number, `${number}\n`);
    await start().load(number);
  }
  expect(start().loaded.map(({ number }) => number)).toEqual([12, 10, 9]);
});
