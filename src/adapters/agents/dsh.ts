import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type Agent,
  type AgentOptions,
  type AgentTurn,
  describeTool,
  promptWithSystem,
  SessionNotFoundError,
} from "./agent";
import { runCli, toError } from "./cli";
import { PartialAnswer } from "./partialAnswer";
import { answerAsText } from "./textAnswer";

interface Reason {
  kind: string;
  error?: { message?: string };
}

type Message =
  | { type: "session"; sessionId: string }
  | { type: "status"; phase: string }
  | { type: "text"; text: string }
  | { type: "tool_call"; tool: string; input?: Record<string, unknown> }
  | { type: "final"; reason: Reason | null; text: string }
  | { type: "error"; message: string };

/** File in the agent's working directory with changes to the headless profile. */
const OVERLAY_FILE = "dsh.json";

/**
 * Keeps out the user's own instructions and skills. Above all, `dsh` would otherwise follow every
 * AGENTS.md next to the files it reads, also those of the reviewed code. It ignores unknown ids.
 */
const OVERLAY = ["agent-instructions", "skill-filesystem"].map((id) => ({ id, disabled: true }));

export const dsh: Agent = {
  name: "DeepSeek Harness",
  command: "dsh",
  website: "https://github.com/deepseek-ai/deepseek-harness",
  options: ["path"], // The model is chosen in the headless profile.
  run: (turn, options) => answerAsText(turn, (asked) => runTurn(asked, options)),
};

async function runTurn(turn: AgentTurn, options: AgentOptions): Promise<string> {
  const partial = new PartialAnswer(turn.onPartial);
  // Text blocks of one assistant message arrive one after the other.
  let text = "";
  let final: { reason: Reason | null; text: string } | undefined;
  let error: string | undefined;
  const overlay = join(turn.cwd, OVERLAY_FILE);
  await writeFile(overlay, JSON.stringify(OVERLAY));
  const args = buildArgs(turn, overlay);
  const stderr = await runCli<Message>(
    options.path,
    args,
    { ...turn, input: promptWithSystem(turn) },
    (message) => {
      if (message.type === "session") turn.onSession(message.sessionId);
      if (message.type === "status" && message.phase === "step_start") text = "";
      if (message.type === "text") {
        text += message.text;
        partial.start();
        partial.push(text);
      }
      if (message.type === "tool_call") {
        turn.onActivity(describeTool(message.tool, message.input ?? {}, turn.cwd));
      }
      if (message.type === "final") final = message;
      if (message.type === "error") error = message.message;
    },
  );
  if (error !== undefined) throw toAgentError(error);
  if (!final) throw toError(stderr);
  if (final.reason?.kind !== "completed") {
    throw toAgentError(final.reason?.error?.message ?? "The agent ended without an answer.");
  }
  return final.text;
}

function buildArgs(turn: AgentTurn, overlay: string): string[] {
  return [
    // The headless profile answers one task from stdin and prints JSON events.
    // Options of the launcher, such as the overlay, have to come first.
    ...["--profile", "headless", "--patch", overlay, "--json"],
    ...(turn.session ? ["--session-id", turn.session] : []),
    "-",
  ];
}

function toAgentError(message: string): Error {
  const missing = /^session ".*" does not exist/.test(message);
  return missing ? new SessionNotFoundError(message) : new Error(message);
}
