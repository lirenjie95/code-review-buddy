import * as vscode from "vscode";
import { AGENT_KINDS, AGENTS, type AgentKind, detectAgent } from "../adapters/agents/registry";
import type { FileOption, ToExtension, ToWebview } from "../webview/agents/protocol";
import { reportErrors } from "./errors";
import { agentKind, agentOptions, chooseAgent, setAgentOption } from "./settings";
import { loadPage } from "./webviewPage";

/** The editor tab in which the user chooses and configures an agent. */
export class AgentPage {
  private panel: vscode.WebviewPanel | undefined;
  /** The latest detection of each agent. Only that one is shown. */
  private readonly detections = new Map<AgentKind, { path: string }>();

  constructor(private readonly extension: vscode.Uri) {}

  open(): void {
    if (this.panel) this.panel.reveal();
    else this.create();
  }

  /** Shows the current settings, and looks for the agents whose path changed. */
  render(): void {
    if (!this.panel) return;
    const agents = AGENT_KINDS.map((kind) => {
      const { name, website, options } = AGENTS[kind];
      const isChosen = kind === agentKind();
      return { kind, name, website, options, isChosen, values: agentOptions(kind) };
    });
    this.post({ type: "agents", agents });
    for (const { kind, values } of agents) {
      if (this.detections.get(kind)?.path !== values.path) {
        reportErrors(this.detect(kind, values.path));
      }
    }
  }

  private create(): void {
    this.panel = vscode.window.createWebviewPanel(
      ...(["reviewBuddy.agents", "Code Review Buddy: Agent", vscode.ViewColumn.Active] as const),
      { retainContextWhenHidden: true },
    );
    this.panel.webview.onDidReceiveMessage((message: ToExtension) =>
      reportErrors(this.receive(message)),
    );
    this.panel.onDidDispose(() => {
      this.panel = undefined;
    });
    loadPage(this.panel.webview, this.extension, "agents");
  }

  private async receive(message: ToExtension): Promise<void> {
    switch (message.type) {
      case "ready":
      case "detect":
        this.detections.clear();
        return this.render();
      case "choose":
        return chooseAgent(message.kind);
      case "set":
        return setAgentOption(message.kind, message.option, message.value);
      case "browse":
        return this.browse(message.kind, message.option);
    }
  }

  private async browse(kind: AgentKind, option: FileOption): Promise<void> {
    const title = `${option === "path" ? "Executable" : "Settings file"} of ${AGENTS[kind].name}`;
    const [file] = (await vscode.window.showOpenDialog({ title, openLabel: "Use" })) ?? [];
    if (file) await setAgentOption(kind, option, file.fsPath);
  }

  private async detect(kind: AgentKind, path: string): Promise<void> {
    const request = { path };
    this.detections.set(kind, request);
    this.post({ type: "detected", kind });
    const detection = await detectAgent(kind, path);
    if (this.detections.get(kind) === request) this.post({ type: "detected", kind, detection });
  }

  private post(message: ToWebview): void {
    this.panel?.webview.postMessage(message);
  }
}
