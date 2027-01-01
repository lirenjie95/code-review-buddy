import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { contributes } from "../package.json";
import {
  AgentNotFoundError,
  type AgentTurn,
  SessionNotFoundError,
} from "../src/adapters/agents/agent";
import {
  AGENT_KINDS,
  AGENTS,
  type AgentKind,
  detectAgent,
  runAgent,
} from "../src/adapters/agents/registry";

const CLI = resolve("test/support/fakeCli.mjs");
const SCHEMA = {
  type: "object",
  properties: {
    answer: { type: "string", minLength: 1 },
    notes: {
      type: "array",
      items: {
        type: "object",
        properties: { risk: { type: "string", enum: ["low", "high"] } },
        required: ["risk"],
      },
    },
  },
};
/** The separator is valid in JSON, but some line readers split there. */
const ANSWER = { answer: "One\u2028line\nTwo" };
const TEXT = JSON.stringify(ANSWER);
const HALVES = [TEXT.slice(0, 16), TEXT.slice(16)];

let directory: string;
let sessions: string[];
let activities: string[];
let partials: unknown[];

beforeEach(() => {
  directory = realpathSync(mkdtempSync(join(tmpdir(), "review-buddy-")));
  vi.stubEnv("FAKE_CLI_DIR", directory);
  [sessions, activities, partials] = [[], [], []];
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(directory, { recursive: true, force: true });
});

function prepare(messages: object[], { stderr = "", exitCode = 0 } = {}): void {
  const stdout = messages.map((message) => `${JSON.stringify(message)}\n`).join("");
  writeFileSync(join(directory, "output.json"), JSON.stringify({ stdout, stderr, exitCode }));
}

function ask(kind: AgentKind, turn: Partial<AgentTurn> = {}, options = {}): Promise<unknown> {
  return runAgent(
    { kind, path: CLI, model: "", effort: "", ...options },
    {
      ...{ cwd: directory, prompt: "PROMPT", systemPrompt: "SYSTEM", schema: SCHEMA },
      signal: new AbortController().signal,
      onSession: (id) => sessions.push(id),
      onActivity: (activity) => activities.push(activity),
      onPartial: (partial) => partials.push(partial),
      ...turn,
    },
  );
}

const call = () => JSON.parse(readFileSync(join(directory, "call.json"), "utf8"));

/** What each CLI prints when it runs a command and then answers. */
const TRANSCRIPTS: Record<AgentKind, object[]> = {
  claude: [
    {
      type: "assistant",
      message: { content: [{ type: "tool_use", name: "Bash", input: { command: "ls" } }] },
    },
    {
      type: "stream_event",
      event: { type: "content_block_start", content_block: { name: "StructuredOutput" } },
    },
    ...HALVES.map((partial_json) => ({
      type: "stream_event",
      event: { type: "content_block_delta", delta: { type: "input_json_delta", partial_json } },
    })),
    { type: "result", structured_output: ANSWER },
  ],
  codex: [
    { type: "thread.started", thread_id: "s1" },
    { type: "item.completed", item: { type: "error", message: "Only a warning." } },
    { type: "item.completed", item: { type: "agent_message", text: "I will look at {it}." } },
    { type: "item.started", item: { type: "command_execution", command: "/bin/zsh -lc ls" } },
    { type: "item.completed", item: { type: "command_execution", command: "/bin/zsh -lc ls" } },
    { type: "item.completed", item: { type: "agent_message", text: TEXT } },
    { type: "turn.completed" },
  ],
  antigravity: [
    { event: "init", init: { cwd: "/" } },
    ...["ACTIVE", "DONE"].map((state) => ({
      event: "step_update",
      step_update: {
        ...{ conversation_id: "s1", step_index: 1, state, step_type: "tool" },
        tool_info: { name: "run_command", parameters: { CommandLine: "ls" } },
      },
    })),
    ...HALVES.map((text_delta) => ({
      event: "step_update",
      step_update: { conversation_id: "s1", step_index: 2, state: "ACTIVE", text_delta },
    })),
    { event: "result", result: { status: "SUCCESS", structured_output: ANSWER } },
  ],
  zcode: [
    { type: "session.titleUpdated", sessionId: "s1", payload: {} },
    ...[
      { kind: "tool_call", delta: "", toolName: "Bash", input: { command: "ls" } },
      { kind: "text_start", delta: "" },
      ...HALVES.map((delta) => ({ kind: "text_delta", delta })),
    ].map((payload) => ({ type: "model.streaming", sessionId: "s1", payload })),
    {
      ...{ type: "model.streaming", sessionId: "subagent" },
      payload: { kind: "tool_call", delta: "", toolName: "Read", input: {} },
    },
    { type: "result", sessionId: "s1", response: TEXT },
  ],
  pi: [
    { type: "session", id: "s1" },
    { type: "tool_execution_start", toolName: "bash", args: { command: "ls" } },
    { type: "message_update", assistantMessageEvent: { type: "text_start" } },
    ...HALVES.map((delta) => ({
      type: "message_update",
      assistantMessageEvent: { type: "text_delta", delta },
    })),
    {
      type: "message_end",
      message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text: TEXT }] },
    },
    { type: "agent_settled" },
  ],
  dsh: [
    { type: "session", sessionId: "s1", cwd: "/" },
    { type: "status", phase: "turn_start", turn: 1 },
    { type: "status", phase: "step_start", turn: 1, step: 1 },
    { type: "text", text: "I will look at {it}." },
    { type: "tool_call", callId: "c1", tool: "bash", input: { command: "ls" } },
    { type: "status", phase: "step_end", turn: 1, step: 1 },
    { type: "status", phase: "step_start", turn: 1, step: 2 },
    { type: "text", text: TEXT },
    { type: "status", phase: "step_end", turn: 1, step: 2 },
    { type: "status", phase: "turn_end", turn: 1, reason: { kind: "completed" } },
    { type: "final", sessionId: "s1", reason: { kind: "completed" }, text: TEXT },
  ],
};

describe.each(AGENT_KINDS)("%s", (kind) => {
  it("returns the answer, and reports the session, the steps and the text so far", async () => {
    prepare(TRANSCRIPTS[kind]);
    expect(await ask(kind)).toEqual(ANSWER);
    expect(new Set(sessions).size).toBe(1);
    expect(activities).toEqual([expect.stringMatching(/ls$/)]);
    if (kind !== "codex") expect(partials.at(-1)).toEqual(ANSWER);
    const { args, input, cwd } = call();
    expect(`${args.join(" ")} ${input}`).toMatch(/SYSTEM[\s\S]*PROMPT/);
    expect(cwd).toBe(directory);
  });

  it("continues a session with the chosen model and effort", async () => {
    prepare(TRANSCRIPTS[kind]);
    await ask(kind, { session: "s1" }, { model: "MODEL", effort: "EFFORT" });
    const args = call().args.join(" ");
    expect(args).toContain("s1");
    expect(args).toMatch(/resume|--conversation|--session-id |--session /);
    const { options } = AGENTS[kind];
    expect(args.includes("MODEL")).toBe(options.includes("model"));
    expect(args.includes("EFFORT")).toBe(options.includes("effort"));
  });

  it("has a setting for each option", () => {
    const { properties } = contributes.configuration;
    const names = Object.keys(properties).filter((n) => n.startsWith(`reviewBuddy.agent.${kind}.`));
    const options = AGENTS[kind].options.map((option) => `reviewBuddy.agent.${kind}.${option}`);
    expect(names.sort()).toEqual([...options].sort());
    expect(properties["reviewBuddy.agent.kind"].enum).toEqual(AGENT_KINDS);
  });
});

describe("runAgent", () => {
  it.each<[AgentKind, object[], string]>([
    ["claude", [{ type: "result", errors: ["No conversation found with session ID: s1"] }], ""],
    ["codex", [], "Error: thread/resume failed: no rollout found for thread id s1 (code -32600)"],
    [
      "antigravity",
      [{ event: "result", result: { status: "ERROR", error: 'conversation "s1" not found' } }],
      "",
    ],
    ["zcode", [], "ZCode Built-in skipped (not-due)\nError: Session not found: s1"],
    ["pi", [], "No session found matching 's1'"],
    [
      "dsh",
      [
        {
          type: "error",
          message: 'session "s1" does not exist; omit --session-id to start a new Session',
        },
      ],
      "",
    ],
  ])("notices when %s does not know the session anymore", async (kind, messages, stderr) => {
    prepare(messages, { stderr, exitCode: 1 });
    await expect(ask(kind, { session: "s1" })).rejects.toThrow(SessionNotFoundError);
  });

  it("keeps instructions of the reviewed code and of the user away from DeepSeek Harness", async () => {
    prepare(TRANSCRIPTS.dsh);
    await ask("dsh");
    const { args } = call();
    expect(args.indexOf("--patch")).toBeLessThan(args.indexOf("--json"));
    const overlay = JSON.parse(readFileSync(args[args.indexOf("--patch") + 1], "utf8"));
    expect(overlay).toContainEqual({ id: "agent-instructions", disabled: true });
    expect(overlay).toContainEqual({ id: "skill-filesystem", disabled: true });
  });

  it("reports why an agent failed", async () => {
    prepare([], { stderr: "Loading\nError: Not signed in\n", exitCode: 1 });
    await expect(ask("zcode")).rejects.toThrow(/^Not signed in$/);
    prepare([{ type: "turn.failed", error: { message: "No quota" } }], { exitCode: 1 });
    await expect(ask("codex")).rejects.toThrow("No quota");
    const failed = { role: "assistant", content: [], stopReason: "error", errorMessage: "Busy" };
    prepare([{ type: "message_end", message: failed }]);
    await expect(ask("pi")).rejects.toThrow("Busy");
    prepare(
      [
        {
          type: "final",
          sessionId: "s1",
          reason: { kind: "error", error: { message: "No quota" } },
          text: "",
        },
      ],
      { exitCode: 1 },
    );
    await expect(ask("dsh")).rejects.toThrow("No quota");
    await expect(ask("pi", {}, { path: "/nonexistent/pi" })).rejects.toThrow(AgentNotFoundError);
  });

  it("does not run an executable of the reviewed code", async () => {
    vi.stubEnv("HOME", "/nonexistent");
    await expect(ask("pi", {}, { path: "./tools/pi" })).rejects.toThrow("/nonexistent/tools/pi");
    copyFileSync(CLI, join(directory, "pi"));
    vi.stubEnv("PATH", ".:");
    await expect(ask("pi", {}, { path: "pi" })).rejects.toThrow(AgentNotFoundError);
  });

  it("checks an answer that the CLI did not check", async () => {
    const answer = (response: string) => prepare([{ type: "result", sessionId: "s1", response }]);
    answer('Here it is:\n```json\n{"answer": "Yes", "notes": null}\n```');
    expect(await ask("zcode")).toEqual({ answer: "Yes" });
    answer('{"answer": ""}');
    await expect(ask("zcode")).rejects.toThrow("answer.answer is empty");
    answer('{"notes": [{"risk": "low"}, {}]}');
    await expect(ask("zcode")).rejects.toThrow("answer.notes[1].risk is missing");
    answer('{"notes": [{"risk": "none"}]}');
    await expect(ask("zcode")).rejects.toThrow('answer.notes[0].risk is "none"');
    answer('{"notes": [null]}');
    await expect(ask("zcode")).rejects.toThrow("answer.notes[0] is not of type object");
    answer("I cannot do that.");
    await expect(ask("zcode")).rejects.toThrow("requested format");
  });
});

describe("detectAgent", () => {
  const install = (folder: string, script: string, name = "codex"): string => {
    mkdirSync(join(directory, folder), { recursive: true });
    const file = join(directory, folder, name);
    writeFileSync(file, `#!/bin/sh\n${script}\n`);
    chmodSync(file, 0o755);
    return file;
  };

  it("finds what a shell would run, and the alternatives", async () => {
    const first = install("a", "echo codex-cli 1.2.3");
    const second = install("b", "echo Broken >&2; exit 1");
    const installed = install(".local/bin", "echo 1.6.7", "agy");
    vi.stubEnv("HOME", directory);
    vi.stubEnv("PATH", ["a", "empty", "b"].map((name) => join(directory, name)).join(":"));
    expect(await detectAgent("codex", "")).toEqual({
      ...{ path: first, others: [second], version: "1.2.3" },
    });
    expect(await detectAgent("codex", second)).toEqual({
      ...{ path: second, others: [first], problem: "Broken" },
    });
    expect(await detectAgent("antigravity", "")).toMatchObject({ path: installed });
    for (const chosen of ["~/.local/bin/agy", ".local/bin/agy", installed]) {
      expect(await detectAgent("antigravity", chosen)).toMatchObject({ path: installed });
    }
    expect(await detectAgent("codex", "agy")).toMatchObject({
      path: installed,
      others: [first, second],
    });
    expect(await detectAgent("codex", "unknown")).toEqual({
      ...{ others: [first, second], problem: 'Cannot run "unknown". Is it installed?' },
    });
    expect(await detectAgent("pi", "")).toEqual({ others: [] });
    expect(await detectAgent("pi", "/nonexistent/pi")).toMatchObject({
      problem: expect.stringContaining("Is it installed?"),
    });
  });
});
