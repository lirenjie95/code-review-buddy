import { join } from "node:path";
import * as vscode from "vscode";
import { forgeOf } from "../adapters/forge";
import type { AgentSlots } from "../review/agentSlots";
import { type Memory, PullRequests } from "../review/pullRequests";
import type { ReviewContextFactory } from "../review/review";
import type { ContextFactory } from "../review/subject";
import { reportErrors, warnOutdated } from "./errors";
import { gitlabHosts, reviewSettings } from "./settings";

/** Connects subjects to VS Code. */
export function subjectContexts(storage: string, slots: AgentSlots): ContextFactory {
  return (repo, onChange) => ({
    ...{ repo, storage, slots, onChange, settings: reviewSettings },
    readWorkingTree: async (path) => {
      const uri = vscode.Uri.file(join(repo.root, path));
      return (await vscode.workspace.openTextDocument(uri)).getText();
    },
  });
}

/** Also connects reviews to GitHub or GitLab. */
export function reviewContexts(
  contextOf: ContextFactory,
  state: vscode.Memento,
): ReviewContextFactory {
  const memory: Memory = {
    get: (key, initial) => state.get(key, initial),
    update: (key, value) => void reportErrors(Promise.resolve(state.update(key, value))),
  };
  return (repo, onChange) => ({
    ...contextOf(repo, onChange),
    pullRequests: new PullRequests(repo, () => forgeOf(repo, gitlabHosts()), memory, warnOutdated),
  });
}
