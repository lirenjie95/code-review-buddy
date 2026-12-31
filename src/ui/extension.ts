import { rm } from "node:fs/promises";
import * as vscode from "vscode";
import { forgeOf } from "../adapters/forge";
import type { GitRepo } from "../adapters/git";
import type { FileChange, ReviewTarget } from "../core/model";
import type { Part } from "../core/notes";
import { AgentSlots } from "../review/agentSlots";
import { Reviews } from "../review/reviews";
import { snapshotsDirectory } from "../review/store";
import { AgentPage } from "./agentPage";
import { AgentTree } from "./agentTree";
import { ChangesView } from "./changesView";
import { DiscussionsView } from "./discussionsView";
import { GeneratedDocuments, openOnDisk, RevisionFiles } from "./documents";
import { reportErrors } from "./errors";
import { GraphView } from "./graphView";
import { GuideCanvas } from "./guideCanvas";
import { GuideController } from "./guideController";
import { NotesView } from "./notesView";
import { PullRequestsView, titleOf } from "./pullRequestsView";
import { Repositories } from "./repositories";
import { ReviewController } from "./reviewController";
import { editPrompt, gitlabHosts, maxAgents, onDidChangeSettings } from "./settings";
import { reviewContexts, subjectContexts } from "./subjectContext";
import { Threads } from "./threads";

let controllers: { close(): Promise<void> }[] = [];

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const { subscriptions, storageUri } = context;
  if (!storageUri) return; // Without a folder there is no repository to review.
  await rm(snapshotsDirectory(storageUri.fsPath), { recursive: true, force: true });

  const repositories = await Repositories.create(subscriptions);
  subscriptions.push(new RevisionFiles(repositories).register());
  const openFile = { title: "Open Diff", command: "reviewBuddy.openFile" };
  const showOverview = { title: "Show Overview", command: "reviewBuddy.showOverview" };
  const changes = new ChangesView(subscriptions, openFile, showOverview);
  const documents = new GeneratedDocuments();
  const notes = new NotesView(context.extensionUri);
  const discussions = new DiscussionsView();
  const callouts = new Threads("reviewBuddy.guide", "Code Review Buddy Guide");
  const canvas = new GuideCanvas(context.extensionUri, (path, line) => guide.openCode(path, line));
  const slots = new AgentSlots(maxAgents);
  const contextOf = subjectContexts(storageUri.fsPath, slots);
  const guide: GuideController = new GuideController(contextOf, {
    tree: new AgentTree("reviewBuddy.guide", subscriptions),
    ...{ threads: callouts, canvas, discussions },
  });
  const views = { changes, notes, documents, guide, discussions };
  const opened = new Reviews(reviewContexts(contextOf, context.workspaceState), {
    onChange: (review) => reviews.follow(review),
    onStateChange: (review) => {
      for (const list of lists) list.update(review);
    },
  });
  const reviews: ReviewController = new ReviewController(context, opened, views);
  controllers = [reviews, guide];

  const agentPage = new AgentPage(context.extensionUri);

  const requireRepository = () => {
    if (repositories.current) return repositories.current;
    throw new Error("Open a folder with a Git repository first.");
  };
  const open = async (target: ReviewTarget) => {
    const repo = requireRepository();
    for (const list of lists) list.select(target);
    await reviews.open(repo, target);
  };
  const openFromList = (target: ReviewTarget) => void reportErrors(open(target));
  const graph = new GraphView(context, repositories, opened, openFromList);
  const pullRequests = new PullRequestsView(context, repositories, opened, openFromList);
  const lists = [graph, pullRequests];

  const commands: Record<string, (...args: never[]) => unknown> = {
    selectRepository: () => repositories.pick(),
    filterBranches: () => graph.filterBranches(),
    reloadGraph: () => graph.reload(),
    searchPullRequests: () => pullRequests.search(),
    showMyPullRequests: () => pullRequests.showMine(),
    reloadPullRequests: () => {
      pullRequests.reload();
      return reviews.followPushes();
    },
    openPullRequest: async (number?: number) => {
      const chosen = number ?? (await askPullRequestNumber(requireRepository()));
      if (chosen) await open({ kind: "pullRequest", number: chosen });
    },
    openChanges: () => reviews.openChanges(),
    openFile: (file: FileChange) => reviews.openFile(file),
    openOnDisk,
    showOverview: () => reviews.showOverview(),
    hideTests: () => reviews.setTestsHidden(true),
    showTests: () => reviews.setTestsHidden(false),
    refresh: () => reviews.refresh(false),
    stop: () => reviews.stop(),
    regenerate: () => reviews.refresh(true),
    regenerateCurrent: () => reviews.refresh(true),
    explainChange: () => reviews.explainChange(),
    togglePart: (key: string, part: Part) => notes.togglePart(key, part),
    askAboutCode: () => discussions.askAboutSelection(),
    submitQuestion: (reply: vscode.CommentReply) => discussions.submit(reply),
    stopAnswer: (thread: vscode.CommentThread) => discussions.stop(thread),
    deleteDiscussion: (thread: vscode.CommentThread) => discussions.remove(thread),
    guideThroughChange: () => reviews.guideThroughChange(),
    askQuestion: () => guide.ask(requireRepository()),
    refreshGuide: () => reviews.refreshGuide(false),
    recreateGuide: () => reviews.refreshGuide(true),
    recreateCurrentGuide: () => reviews.refreshGuide(true),
    stopGuide: () => guide.stop(),
    openCanvas: (callout?: string) => guide.openCanvas(callout),
    openCode: (path: string, line: number) => guide.openCode(path, line),
    editPrompt,
    configureAgent: () => agentPage.open(),
  };
  for (const [name, handler] of Object.entries(commands)) {
    const run = (...args: never[]) => reportErrors(Promise.resolve().then(() => handler(...args)));
    subscriptions.push(vscode.commands.registerCommand(`reviewBuddy.${name}`, run));
  }

  const keepAlive = { webviewOptions: { retainContextWhenHidden: true } };
  subscriptions.push(
    ...[notes, callouts, discussions, documents.register()],
    onDidChangeSettings(() => {
      slots.fill();
      reportErrors(reviews.applySettings());
      agentPage.render();
    }),
    vscode.window.registerWebviewViewProvider("reviewBuddy.graph", graph, keepAlive),
    vscode.window.registerWebviewViewProvider("reviewBuddy.pullRequests", pullRequests, keepAlive),
  );
}

export async function deactivate(): Promise<void> {
  await Promise.allSettled(controllers.map((controller) => controller.close()));
}

async function askPullRequestNumber(repo: GitRepo): Promise<number | undefined> {
  const { noun } = await forgeOf(repo, gitlabHosts());
  const input = await vscode.window.showInputBox({
    title: `Open ${titleOf(noun)}`,
    prompt: `Number of the ${noun}`,
    validateInput: (text) => (/^[#!]?\d+$/.test(text.trim()) ? undefined : "Enter a number"),
  });
  return input ? Number(input.trim().replace(/^[#!]/, "")) : undefined;
}
