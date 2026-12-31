import * as vscode from "vscode";
import type { AgentOption, AgentOptions } from "../adapters/agents/agent";
import { AGENTS, type AgentKind } from "../adapters/agents/registry";
import type { Scope } from "../core/explanations";
import type { TestSettings } from "../core/testCode";
import type { ReviewSettings } from "../review/subject";

const SECTION = "reviewBuddy";

function read<T>(key: string): T {
  // Every setting has a default in package.json.
  return vscode.workspace.getConfiguration(SECTION).get(key) as T;
}

/** Changes the setting where it takes effect. */
async function write(key: string, value: string | undefined): Promise<void> {
  const settings = vscode.workspace.getConfiguration(SECTION);
  const { Global, Workspace } = vscode.ConfigurationTarget;
  const isLocal = settings.inspect(key)?.workspaceValue !== undefined;
  await settings.update(key, value, isLocal ? Workspace : Global);
}

export function reviewSettings(): ReviewSettings {
  return {
    scope: read<Scope>("explain.scope"),
    language: read<string>("explain.language") || vscode.env.language,
    explainInstructions: read("explain.prompt"),
    guideInstructions: read("guide.prompt"),
    questionInstructions: read("question.prompt"),
    agent: { kind: agentKind(), ...agentOptions(agentKind()) },
  };
}

/** How many agents may run at the same time. Zero means that there is no limit. */
export function maxAgents(): number {
  return read("agent.maxParallel");
}

export function isGuideAutomatic(): boolean {
  return read("guide.automatic");
}

export function agentKind(): AgentKind {
  return read("agent.kind");
}

/** Options that an agent does not have are empty. */
export function agentOptions(kind: AgentKind): AgentOptions {
  const option = (name: AgentOption) =>
    AGENTS[kind].options.includes(name) ? read<string>(`agent.${kind}.${name}`) : "";
  return { path: option("path"), model: option("model"), effort: option("effort") };
}

export async function chooseAgent(kind: AgentKind): Promise<void> {
  await write("agent.kind", kind);
}

/** An empty value restores the default. */
export async function setAgentOption(
  kind: AgentKind,
  option: AgentOption,
  value: string,
): Promise<void> {
  await write(`agent.${kind}.${option}`, value || undefined);
}

export function testSettings(): TestSettings {
  return { files: read("tests.patterns"), inline: read("tests.inline") };
}

/** The hosts of GitLab that do not have it in their name. */
export function gitlabHosts(): string[] {
  return read("gitlab.hosts");
}

export function editPrompt(): Thenable<unknown> {
  return vscode.commands.executeCommand("workbench.action.openSettings", `${SECTION} prompt`);
}

export function onDidChangeSettings(listener: () => void): vscode.Disposable {
  return vscode.workspace.onDidChangeConfiguration((event) => {
    if (event.affectsConfiguration(SECTION)) listener();
  });
}
