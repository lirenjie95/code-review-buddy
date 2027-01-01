import { homedir } from "node:os";
import { run } from "../process";
import { type Agent, AgentNotFoundError, type AgentOptions, type AgentTurn } from "./agent";
import { antigravity } from "./antigravity";
import { claude } from "./claude";
import { codex } from "./codex";
import { dsh } from "./dsh";
import { findExecutables } from "./executables";
import { pi } from "./pi";
import { zcode } from "./zcode";

export const AGENTS = { claude, codex, antigravity, zcode, pi, dsh } satisfies Record<
  string,
  Agent
>;

export type AgentKind = keyof typeof AGENTS;

export const AGENT_KINDS = Object.keys(AGENTS) as AgentKind[];

export interface AgentSettings extends AgentOptions {
  kind: AgentKind;
}

/** What is known about an agent on this machine. */
export interface Detection {
  /** The executable that is used. Unset if there is none. */
  path?: string;
  /** Other executables of the same name. */
  others: string[];
  version?: string;
  /** Why the executable does not work. */
  problem?: string;
}

/** Runs one turn of the chosen agent and returns the answer. */
export async function runAgent(settings: AgentSettings, turn: AgentTurn): Promise<unknown> {
  const agent = AGENTS[settings.kind];
  const name = settings.path || agent.command;
  const [path] = await findExecutables(name);
  if (!path) throw new AgentNotFoundError(name);
  return agent.run(turn, { ...settings, path });
}

/** Looks for an agent, at the given path if there is one, and asks for its version. */
export async function detectAgent(kind: AgentKind, chosen: string): Promise<Detection> {
  const found = await findExecutables(AGENTS[kind].command);
  const [path] = chosen ? await findExecutables(chosen) : found;
  const others = found.filter((other) => other !== path);
  if (!path) return { others, ...(chosen && { problem: new AgentNotFoundError(chosen).message }) };
  try {
    const output = await run(path, ["--version"], { cwd: homedir() });
    return { path, others, version: /\d+(\.\d+)+\S*/.exec(output)?.[0] };
  } catch (error) {
    return { path, others, problem: error instanceof Error ? error.message : String(error) };
  }
}
