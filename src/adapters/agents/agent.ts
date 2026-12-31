export type AgentOption = "path" | "settings" | "model" | "effort";

/** What the user chose for an agent. Whatever is empty is left to its CLI. */
export type AgentOptions = Record<AgentOption, string>;

export interface AgentTurn {
  cwd: string;
  prompt: string;
  systemPrompt: string;
  /** JSON schema of the answer. */
  schema: object;
  /** The conversation to continue. Without it, a new one starts. */
  session?: string;
  signal: AbortSignal;
  /** Receives the id under which the conversation can be continued. */
  onSession(id: string): void;
  /** Receives the answer while it is being written; its last elements may be incomplete. */
  onPartial(answer: unknown): void;
  onActivity(description: string): void;
}

/** A coding agent that can be used through its command line. */
export interface Agent {
  name: string;
  /** Name of the executable. */
  command: string;
  website: string;
  /** What can be chosen when running it. */
  options: readonly AgentOption[];
  /** Runs one turn of a headless session and returns the answer, which matches the schema. */
  run(turn: AgentTurn, options: AgentOptions): Promise<unknown>;
}

export class AgentNotFoundError extends Error {
  constructor(command: string) {
    super(`Cannot run "${command}". Is it installed?`);
  }
}

export class SessionNotFoundError extends Error {}

/** For CLIs that do not accept a system prompt: the conversation starts with it. */
export function promptWithSystem({ session, systemPrompt, prompt }: AgentTurn): string {
  return session ? prompt : `${systemPrompt}\n\n${prompt}`;
}

/** Tells in one line what a tool is used for. */
export function describeTool(name: string, input: Record<string, unknown>, cwd: string): string {
  const { file_path, command, pattern, path } = input;
  const first = Object.values(input).find((value) => typeof value === "string");
  const detail = String(file_path ?? command ?? pattern ?? path ?? first ?? "");
  return `${name} ${detail.replaceAll(`${cwd}/`, "")}`;
}
