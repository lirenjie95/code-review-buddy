import { randomUUID } from "node:crypto";
import {
  type Agent,
  type AgentOptions,
  type AgentTurn,
  describeTool,
  SessionNotFoundError,
} from "./agent";
import { runCli, toError } from "./cli";
import { fromHome } from "./executables";
import { PartialAnswer } from "./partialAnswer";

const ANSWER_TOOL = "StructuredOutput";

interface Result {
  type: "result";
  result?: string;
  errors?: string[];
  structured_output?: unknown;
}

interface StreamEvent {
  type: string;
  content_block?: { name?: string };
  delta?: { type: string; partial_json?: string };
}

type Message = { parent_tool_use_id?: string } & (
  | Result
  | { type: "stream_event"; event: StreamEvent }
  | {
      type: "assistant";
      message: { content: { type: string; name?: string; input?: Record<string, unknown> }[] };
    }
);

export const claude: Agent = {
  name: "Claude Code",
  command: "claude",
  website: "https://code.claude.com/docs",
  options: ["path", "settings", "model", "effort"],

  async run(turn, options) {
    const session = turn.session ?? randomUUID();
    turn.onSession(session);
    const partial = new PartialAnswer(turn.onPartial);
    let result: Result | undefined;
    const args = buildArgs(turn, session, options);
    const stderr = await runCli<Message>(
      options.path,
      args,
      { ...turn, input: turn.prompt },
      (message) => {
        if (message.type === "result") result = message;
        if (message.parent_tool_use_id) return; // Subagent traffic.
        if (message.type === "stream_event") follow(message.event, partial);
        if (message.type !== "assistant") return;
        for (const { type, name = "", input = {} } of message.message.content) {
          if (type !== "tool_use" || name === ANSWER_TOOL) continue;
          turn.onActivity(describeTool(name, input, turn.cwd));
        }
      },
    );
    if (!result) throw toError(stderr);
    if (result.structured_output === undefined) throw describeResult(result);
    return result.structured_output;
  },
};

function buildArgs(turn: AgentTurn, session: string, options: AgentOptions): string[] {
  const { settings, model, effort } = options;
  return [
    "--print",
    // Full permissions, but none of the user's own instructions, hooks, plugins or MCP servers.
    "--safe-mode",
    ...["--permission-mode", "bypassPermissions"],
    ...["--output-format", "stream-json", "--verbose", "--include-partial-messages"],
    ...["--append-system-prompt", turn.systemPrompt],
    ...["--json-schema", JSON.stringify(turn.schema)],
    ...[turn.session ? "--resume" : "--session-id", session],
    // Safe mode still applies its `env`, which can select another provider.
    ...(settings ? ["--settings", fromHome(settings)] : []),
    ...(model ? ["--model", model] : []),
    ...(effort ? ["--effort", effort] : []),
  ];
}

/** The answer is written as the input of a tool. */
function follow({ type, content_block, delta }: StreamEvent, partial: PartialAnswer): void {
  if (type === "content_block_start") partial.start(content_block?.name === ANSWER_TOOL);
  if (delta?.type === "input_json_delta") partial.push(delta.partial_json ?? "");
}

function describeResult(result: Result): Error {
  const message = result.errors?.join("\n") || result.result || "The agent returned no answer.";
  return message.startsWith("No conversation found")
    ? new SessionNotFoundError(message)
    : new Error(message);
}
