import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GitHub } from "../src/adapters/github";
import type { Passage } from "../src/core/discussions";
import type { PullRequestSummary, ReviewTarget } from "../src/core/model";
import { AgentSlots } from "../src/review/agentSlots";
import { PullRequests } from "../src/review/pullRequests";
import { CodeQuestion } from "../src/review/question";
import { Review, type ReviewContext } from "../src/review/review";
import { type ReviewState, Reviews } from "../src/review/reviews";
import type { ReviewSettings } from "../src/review/subject";
import { createMemory } from "./support/memory";
import { TempRepo } from "./support/tempRepo";

const lines = (...changes: [number, string][]) => {
  const content = Array.from({ length: 40 }, (_, i) => `line ${i}`);
  for (const [index, text] of changes) content[index] = text;
  return `${content.join("\n")}\n`;
};

let temp: TempRepo;
let settings: ReviewSettings;
let context: ReviewContext;
let github: GitHub;
/** Why changes are not the latest ones. */
let warnings: string[];
let onChange: () => void;
/** How many agents may run at the same time. */
let limit: number;

beforeEach(() => {
  temp = new TempRepo();
  vi.stubEnv("FAKE_CLAUDE_DIR", temp.directory);
  settings = {
    ...{ scope: "all", language: "en" },
    ...{ explainInstructions: "Be kind.", guideInstructions: "Be visual." },
    questionInstructions: "Be brief.",
    agent: {
      ...{ kind: "claude", path: resolve("test/support/fakeClaude.mjs") },
      ...{ settings: "", model: "", effort: "" },
    },
  };
  onChange = () => {};
  limit = 0;
  github = new GitHub(temp.repo);
  warnings = [];
  context = {
    repo: temp.repo,
    pullRequests: new PullRequests(temp.repo, github, createMemory(), ({ message }) =>
      warnings.push(message),
    ),
    storage: join(temp.directory, "storage"),
    slots: new AgentSlots(() => limit),
    settings: () => settings,
    readWorkingTree: (path) => readFile(join(temp.root, path), "utf8"),
    onChange: () => onChange(),
  };
});
afterEach(() => {
  vi.unstubAllEnvs();
  temp.dispose();
});

const calls = () =>
  readFileSync(join(temp.directory, "calls.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));

function commitTarget(): ReviewTarget {
  temp.commit("base", { "a.txt": lines() });
  return { kind: "commit", sha: temp.commit("change", { "a.txt": lines([5, "x"], [30, "y"]) }) };
}

/** Makes the agent write its answer, but not finish until the returned function is called. */
function hang(): () => void {
  const file = join(temp.directory, "hang");
  writeFileSync(file, "");
  return () => rmSync(file);
}

const passage = (line: number, text: string): Passage => ({
  ...{ version: "head", path: "a.txt", line, endLine: line, text },
});

/** A pull request whose head the test can move, until GitHub cannot be reached. */
function pullRequest(): {
  target: ReviewTarget;
  push(content: string): void;
  disconnect(): void;
} {
  const base = temp.commit("base", { "a.txt": lines() });
  let head = base;
  const pullRequest: PullRequestSummary = {
    ...{ number: 7, title: "PR", author: { login: "me" }, state: "OPEN", isDraft: false },
    ...{ additions: 2, deletions: 2 },
  };
  github.resolve = async () => ({ base, head, pullRequest });
  return {
    target: { kind: "pullRequest", number: 7 },
    push: (content) => {
      head = temp.commit("push", { "a.txt": content });
    },
    disconnect: () => {
      github.resolve = () => Promise.reject(new Error("error connecting to api.github.com"));
    },
  };
}

/** Resolves as soon as a condition holds after a change. */
function until(condition: () => boolean): Promise<void> {
  return new Promise((done) => {
    onChange = () => condition() && done();
  });
}

describe("Discussions", () => {
  it("answers questions in the conversation of the review and keeps them", async () => {
    const target = commitTarget();
    const review = await Review.open(target, context);
    await review.explainGap();
    await review.discussions.start({ ...passage(5, "x"), selection: "x" }, "Why?");
    const [discussion] = review.discussions.visible;
    if (!discussion) throw new Error("expected a discussion");
    await review.discussions.ask(discussion, "And then?");
    await review.regenerate();

    const [explained, first, second] = calls();
    expect(first).toMatchObject({ resumed: true, session: explained.session });
    expect(first.hunks).toHaveLength(2);
    expect(first.prompt).toContain("Be brief.");
    expect(first.prompt).toContain("Selected in this line: x");
    expect(first.prompt).not.toContain("Earlier question");
    expect(second.prompt).toMatch(
      /Earlier question: Why\?\nAnswer: First line[\s\S]*Question: And then\?/,
    );

    const reopened = await Review.open(target, context);
    const answer = "First line\nSecond line";
    expect(reopened.discussions.visible).toMatchObject([
      {
        exchanges: [
          { question: "Why?", answer },
          { question: "And then?", answer },
        ],
      },
    ]);
    const [kept] = reopened.discussions.visible;
    if (kept) await reopened.discussions.remove(kept);
    expect((await Review.open(target, context)).discussions.visible).toEqual([]);
  });

  it("follows the code of a pull request and hides what is gone", async () => {
    const { target, push } = pullRequest();
    push(lines([5, "x"], [30, "y"]));
    const review = await Review.open(target, context);
    await review.discussions.start(passage(5, "x"), "One?");
    await review.discussions.start(passage(30, "y"), "Two?");
    await review.discussions.start({ ...passage(5, "line 5"), version: "base" }, "Three?");
    push(`new\n${lines([5, "x"])}`);
    await review.update();
    const places = review.discussions.visible.map(({ passage: { version, line } }) => [
      version,
      line,
    ]);
    expect(places).toEqual([
      ["head", 6],
      ["base", 5],
    ]);
  });

  it("stops one question without touching other work", async () => {
    const finish = hang();
    const review = await Review.open(commitTarget(), context);
    const { discussions } = review;
    const answered = until(() => discussions.visible[0]?.exchanges[0]?.answer === "First line\n");
    const running = discussions.start(passage(5, "x"), "Running?");
    const waiting = discussions.start(passage(5, "x"), "Waiting?");
    const guide = review.createGuide(false);
    await answered;
    const [first, second] = discussions.visible;
    if (!first || !second) throw new Error("expected two discussions");
    expect([first, second].map((one) => discussions.stateOf(one))).toEqual([
      ...["answering", "waiting"],
    ]);

    finish();
    discussions.stop(second);
    expect(discussions.stateOf(second)).toBe("done");
    const again = discussions.ask(second, "Again?");
    discussions.stop(first);
    await Promise.all([running, waiting, guide]);
    expect(discussions.stateOf(second)).not.toBe("done");
    await again;
    expect(first.exchanges).toEqual([{ question: "Running?", answer: "First line\n" }]);
    expect(second.exchanges).toEqual([
      { question: "Waiting?" },
      { question: "Again?", answer: "First line\nSecond line" },
    ]);
    expect(discussions.stateOf(first)).toBe("done");
    expect(calls()).toHaveLength(3);
    expect(review.guide).toBeDefined();
  });

  it("keeps a question that was waiting when the agent was stopped", async () => {
    hang();
    const target = commitTarget();
    const review = await Review.open(target, context);
    const running = until(() => Object.keys(review.explanations.hunks).length > 0);
    review.explainGap();
    const asked = review.discussions.start(passage(5, "x"), "Lost?");
    await running;
    await review.stop();
    await asked;
    expect((await Review.open(target, context)).discussions.visible).toMatchObject([
      { exchanges: [{ question: "Lost?" }] },
    ]);
  });

  it("asks about code on disk while following a guide", async () => {
    temp.commit("base", { "a.txt": lines() });
    const question = await CodeQuestion.open("How?", context);
    temp.write("a.txt", lines([3, "edited"]));
    await question.discussions.start({ ...passage(3, "edited"), version: "disk" }, "This?");
    expect(calls()[0].prompt).toMatch(
      /How\?[\s\S]*a\.txt, lines 4 to 4 in the reviewer's working tree/,
    );
    expect((await CodeQuestion.open("How?", context)).discussions.visible).toHaveLength(1);
    temp.write("a.txt", lines());
    expect((await CodeQuestion.open("How?", context)).discussions.visible).toEqual([]);
  });
});

describe("Review", () => {
  it("explains a new change once and serves it from the cache afterwards", async () => {
    const target = commitTarget();
    const review = await Review.open(target, context);
    expect(review.isUnexplained).toBe(true);
    await review.explainGap();
    expect(review.explanations.overview).toBe("What it does");
    expect(Object.keys(review.explanations.hunks)).toHaveLength(2);

    const reopened = await Review.open(target, context);
    expect(reopened.isUnexplained).toBe(false);
    await reopened.explainGap();
    expect(calls()).toHaveLength(1);
  });

  it("continues the conversation with only the hunks a push changed", async () => {
    const { target, push } = pullRequest();
    push(lines([5, "x"], [30, "y"]));
    const review = await Review.open(target, context);
    await review.explainGap();
    push(lines([5, "x"], [30, "z"]));
    await review.update();
    expect(review.gap).toMatchObject({ hunks: [{ newRange: { start: 28 } }], overview: true });
    await review.explainGap();

    const [first, second] = calls();
    expect(second).toMatchObject({ resumed: true, session: first.session, cwd: first.cwd });
    expect(first.hunks).toHaveLength(2);
    expect(second.hunks).toHaveLength(1);
  });

  it("shows a pull request with its explanations and guide when GitHub is out of reach", async () => {
    const { target, push, disconnect } = pullRequest();
    push(lines([5, "x"], [30, "y"]));
    const review = await Review.open(target, context);
    await review.explainGap();
    await review.createGuide(false);
    disconnect();
    const { change } = review;
    await review.update();
    expect(review.change).toEqual(change);

    const reopened = await Review.open(target, context);
    expect(reopened.change).toEqual(change);
    expect(reopened.explanations).toEqual(review.explanations);
    expect(reopened.gap).toEqual({ hunks: [], overview: false });
    expect(reopened.isGuideCurrent).toBe(true);
    expect(warnings).toHaveLength(2);
  });

  it("still explains a single hunk after the change was reloaded", async () => {
    const review = await Review.open(commitTarget(), context);
    const [hunk] = review.change.files[0]?.hunks ?? [];
    if (!hunk) throw new Error("expected a hunk");
    await review.update();
    await review.explainHunk(hunk);
    expect(calls()[0].hunks).toEqual([hunk.id]);
    expect(review.isUnexplained).toBe(true);
  });

  it("starts over when the conversation expired or its setup changed", async () => {
    const review = await Review.open(commitTarget(), context);
    await review.explainGap();
    const [hunk] = review.change.files[0]?.hunks ?? [];
    if (!hunk) throw new Error("expected a hunk");

    writeFileSync(join(temp.directory, "expired"), "");
    await review.explainHunk(hunk);
    rmSync(join(temp.directory, "expired"));
    settings = { ...settings, agent: { ...settings.agent, model: "other" } };
    await review.explainHunk(hunk);
    await review.explainHunk(hunk);

    expect(calls().map((c) => c.resumed)).toEqual([false, true, false, false, true]);
    expect(new Set(calls().map((c) => c.session)).size).toBe(3);
    expect(calls()[3].args.join(" ")).toContain("--model other");

    settings = { ...settings, agent: { ...settings.agent, settings: "/other.json" } };
    await review.explainHunk(hunk);
    expect(calls().at(-1)).toMatchObject({ resumed: false });
  });

  it("starts a new conversation to regenerate the explanations, and keeps the guide", async () => {
    const review = await Review.open(commitTarget(), context);
    await review.explainGap();
    await review.createGuide(false);
    await review.regenerate();
    expect(calls().map(({ hunks, resumed }) => [hunks.length, resumed])).toEqual([
      [2, false],
      [2, true],
      [2, false],
    ]);
    expect(review.guide).toBeDefined();
  });

  it("keeps the explanations when they cannot be regenerated", async () => {
    const target = commitTarget();
    const review = await Review.open(target, context);
    await review.explainGap();
    const { overview, overviewOf, hunks } = structuredClone(review.explanations);
    const { path } = settings.agent;
    settings.agent.path = "/nonexistent/claude";
    await expect(review.regenerate()).rejects.toThrow("Is it installed?");
    expect(review.explanations).toMatchObject({ overview, overviewOf, hunks });

    settings.agent.path = path;
    hang();
    const isExplaining = until(() => Object.keys(review.explanations.hunks).length === 1);
    const regenerated = review.regenerate();
    await isExplaining;
    await review.stop();
    await regenerated;
    const reopened = await Review.open(target, context);
    expect(reopened.explanations).toMatchObject({ overview, overviewOf, hunks });
  });

  it("answers questions one after the other and does not repeat finished work", async () => {
    const review = await Review.open(commitTarget(), context);
    await Promise.all([
      ...[review.explainGap(), review.explainGap()],
      ...[review.createGuide(false), review.createGuide(false)],
    ]);
    expect(calls().map(({ hunks, resumed }) => [hunks.length, resumed])).toEqual([
      [2, false],
      [2, true],
    ]);
    expect(review.explanations.overview).toBe("What it does");
    expect(review.guide).toBeDefined();

    await review.createGuide(true);
    expect(calls()).toHaveLength(3);
  });

  it("keeps finished notes when stopped, and deletes the snapshot when closed", async () => {
    hang();
    const target = commitTarget();
    const review = await Review.open(target, context);
    const partial = until(() => Object.keys(review.explanations.hunks).length > 0);
    review.explainGap();
    review.createGuide(false);
    await partial;
    await review.stop();
    expect(review.steps).toEqual([]);
    expect(calls()).toHaveLength(1); // The guide that was waiting is dropped, too.
    review.close();
    await review.stop(); // Does not cancel the closing.
    await review.explainGap(); // Is dropped.
    expect(calls()).toHaveLength(1);
    expect(existsSync(calls()[0].cwd)).toBe(false);

    const reopened = await Review.open(target, context);
    expect(Object.keys(reopened.explanations.hunks).length).toBeGreaterThan(0);
    expect(reopened.isUnexplained).toBe(true);
  });

  it("finishes all work before the snapshot is deleted, and creates it again", async () => {
    const review = await Review.open(commitTarget(), context);
    review.explainGap();
    review.createGuide(false);
    expect(review.isBusy).toBe(true);
    await review.release();
    expect(review.isBusy).toBe(false);
    expect(review.isUnexplained).toBe(false);
    expect(review.guide).toBeDefined();
    const [{ cwd }] = calls();
    expect(existsSync(cwd)).toBe(false);

    await review.createGuide(true);
    expect(calls()).toHaveLength(3);
    expect(existsSync(cwd)).toBe(true);
  });

  it("writes a guide in the same conversation and notices when it is out of date", async () => {
    const { target, push } = pullRequest();
    push(lines([5, "x"]));
    const review = await Review.open(target, context);
    await review.explainGap();
    await review.createGuide(false);
    expect(review.guide?.tour).toEqual(["c1"]);
    expect(review.isGuideCurrent).toBe(true);
    const [explained, guided] = calls();
    expect(guided).toMatchObject({ resumed: true, session: explained.session });
    expect(guided.prompt).toContain("Be visual.");

    push(lines([5, "y"]));
    await review.update();
    expect(review.isGuideCurrent).toBe(false);
    expect((await Review.open(target, context)).guide).toEqual(review.guide);
  });

  it("answers a question about the current commit from the cache the second time", async () => {
    temp.commit("base", { "a.txt": lines() });
    const question = await CodeQuestion.open("How?", context);
    await question.createGuide(false);
    expect(calls()[0].prompt).toContain("How?");
    expect((await CodeQuestion.open("How?", context)).guide).toEqual(question.guide);
    temp.commit("next", { "a.txt": "new" });
    expect((await CodeQuestion.open("How?", context)).guide).toBeUndefined();
  });

  it("reports a missing CLI", async () => {
    settings = { ...settings, agent: { ...settings.agent, path: "/nonexistent/claude" } };
    const review = await Review.open(commitTarget(), context);
    await expect(review.explainGap()).rejects.toThrow(/^\w{8} change: .*Is it installed\?$/);
  });
});

describe("Reviews", () => {
  /** Two commits that change the same file. */
  function commits(): ReviewTarget[] {
    temp.commit("base", { "a.txt": lines() });
    return ["x", "y"].map((text) => ({
      kind: "commit",
      sha: temp.commit(text, { "a.txt": lines([5, text], [30, text]) }),
    }));
  }

  function createReviews() {
    const states: [target: ReviewTarget, state: Promise<ReviewState>][] = [];
    const reviews: Reviews = new Reviews((_, onChange) => ({ ...context, onChange }), {
      onChange: () => onChange(),
      onStateChange: ({ target }) => states.push([target, reviews.stateOf(temp.repo, target)]),
    });
    const open = (target: ReviewTarget) => reviews.open(temp.repo, target);
    const stateOf = (target: ReviewTarget) => reviews.stateOf(temp.repo, target);
    return { reviews, states, open, stateOf };
  }

  it("has one object for each target, and tries again after a failure", async () => {
    const { open } = createReviews();
    const [first, second] = commits() as [ReviewTarget, ReviewTarget];
    const [a, b, c] = await Promise.all([open(first), open({ ...first }), open(second)]);
    expect(a).toBe(b);
    expect(a).not.toBe(c);

    const later = { kind: "commit", sha: "1".repeat(40) } as const;
    await expect(open(later)).rejects.toThrow();
    await expect(open(later)).rejects.toThrow();
  });

  it("tells what the agent works on until all of it is done, and what was done earlier", async () => {
    const { states, open } = createReviews();
    const [first, second] = commits() as [ReviewTarget, ReviewTarget];
    const review = await open(first);
    await Promise.all([review.explainGap(), review.createGuide(false)]);
    const changes = states.map(async ([target, state]) => [target, await state]);
    expect(await Promise.all(changes)).toEqual([
      [first, "busy"],
      [first, "done"],
    ]);
    const { stateOf } = createReviews();
    expect(await stateOf(first)).toBe("done");
    expect(await stateOf(second)).toBe("new");
  });

  it("stops one review without touching another", async () => {
    const { reviews, open, stateOf } = createReviews();
    const targets = commits() as [ReviewTarget, ReviewTarget];
    const [first, second] = await Promise.all([open(targets[0]), open(targets[1])]);
    hang();
    const started = until(() =>
      [first, second].every(({ explanations }) => Object.keys(explanations.hunks).length > 0),
    );
    const works = [first.explainGap(), second.explainGap()];
    await started; // Both at the same time, because nothing limits them.
    await reviews.stop(temp.repo, targets[0]);
    expect(await Promise.all(targets.map(stateOf))).toEqual(["new", "busy"]);
    await reviews.close();
    await Promise.all(works);
    expect(await stateOf(targets[1])).toBe("new"); // Some of the notes are missing.
  });

  it("only cancels what is not finished", async () => {
    const { reviews, open, stateOf } = createReviews();
    const [target] = commits() as [ReviewTarget];
    const review = await open(target);
    await review.explainGap();
    const finish = hang();
    const isWriting = until(() => review.steps.length > 0);
    const guide = review.createGuide(false);
    await isWriting;
    await reviews.stop(temp.repo, target);
    await guide;
    expect(await stateOf(target)).toBe("done");

    finish();
    await review.createGuide(false);
    hang();
    const isExplaining = until(() => Object.keys(review.explanations.hunks).length === 0);
    const explanations = review.regenerate();
    await isExplaining;
    await reviews.stop(temp.repo, target);
    await explanations;

    const reopened = await Review.open(target, context);
    expect(reopened.guide).toEqual(review.guide);
    expect(reopened.guide).toBeDefined();
  });

  it("runs no more agents at the same time than allowed", async () => {
    limit = 1;
    const { open } = createReviews();
    const targets = commits() as [ReviewTarget, ReviewTarget];
    const [first, second] = await Promise.all([open(targets[0]), open(targets[1])]);
    const finish = hang();
    const started = until(() => Object.keys(first.explanations.hunks).length > 0);
    first.explainGap();
    const waiting = second.explainGap();
    await started;
    expect(second.steps).toEqual(["Waiting for other agents to finish"]);

    await second.stop(); // Leaves the line.
    await waiting;
    expect(calls()).toHaveLength(1);

    const again = second.explainGap();
    finish();
    await first.stop();
    await again;
    expect(calls()).toHaveLength(2);
    expect(second.isUnexplained).toBe(false);
  });

  it("starts waiting agents when the limit is raised", async () => {
    limit = 1;
    const { reviews, open } = createReviews();
    const targets = commits() as [ReviewTarget, ReviewTarget];
    const [first, second] = await Promise.all([open(targets[0]), open(targets[1])]);
    hang();
    const started = until(() => Object.keys(first.explanations.hunks).length > 0);
    first.explainGap();
    second.explainGap();
    await started;
    const startedToo = until(() => Object.keys(second.explanations.hunks).length > 0);
    limit = 2;
    context.slots.fill();
    await startedToo;
    await reviews.close();
  });
});
