import type { AgentOption, AgentOptions } from "../../adapters/agents/agent";
import type { AgentKind, Detection } from "../../adapters/agents/registry";

/** Options that are files, which can be picked in a dialog. */
export type FileOption = Extract<AgentOption, "path" | "settings">;

/** Messages between the page that configures the agents and the extension. */
export type ToExtension =
  | { type: "ready" }
  | { type: "detect" }
  | { type: "choose"; kind: AgentKind }
  | { type: "set"; kind: AgentKind; option: AgentOption; value: string }
  | { type: "browse"; kind: AgentKind; option: FileOption };

export type ToWebview =
  | { type: "agents"; agents: AgentForm[] }
  /** Without a detection, it is still running. */
  | { type: "detected"; kind: AgentKind; detection?: Detection };

export interface AgentForm {
  kind: AgentKind;
  name: string;
  website: string;
  isChosen: boolean;
  /** What can be chosen for this agent. */
  options: readonly AgentOption[];
  values: AgentOptions;
}
