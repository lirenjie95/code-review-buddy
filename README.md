<p align="center">
  <img src="media/logo.png" width="128" alt="Code Review Buddy">
</p>

<h1 align="center">Code Review Buddy</h1>

<p align="center">
  <b>Understand a change before you judge it.</b><br>
  Your coding agent explains commits and pull requests right next to the code, in VS Code's own diff editor.
  Works with Claude Code, Codex, Antigravity, ZCode and Pi.
</p>

<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=ihciah.code-review-buddy"><img src="https://vsmarketplacebadges.dev/version-short/ihciah.code-review-buddy.svg" alt="Marketplace version"></a>
  <a href="https://marketplace.visualstudio.com/items?itemName=ihciah.code-review-buddy"><img src="https://vsmarketplacebadges.dev/installs-short/ihciah.code-review-buddy.svg" alt="Installs"></a>
  <a href="https://github.com/ihciah/code-review-buddy/actions/workflows/ci.yml"><img src="https://github.com/ihciah/code-review-buddy/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/ihciah/code-review-buddy/blob/HEAD/LICENSE"><img src="https://img.shields.io/github/license/ihciah/code-review-buddy" alt="License"></a>
</p>

<p align="center">
  <b>English</b> · <a href="https://github.com/ihciah/code-review-buddy/blob/HEAD/README.zh-CN.md">简体中文</a>
</p>

![Notes below the lines they explain, with their risk](docs/images/notes.png)

_The commit in this demo makes payments retry. The note points out that every attempt sends a new idempotency key, so a customer can be charged twice._

## What you get

### 💬 Explanations where the code is

Notes appear below the lines they are about. Each one tells what changed and, where it matters, why and what could go wrong. An overview explains the change as a whole.

Every note is rated 🔴 high, 🟡 medium or 🔵 low risk. The colors run along the code, and high and medium also show up in the scroll bar, so you see where to look first. Next to the risk, a note tells what kind of code it is about: 🟩 core, 🟪 supporting, ⬜ plumbing, 🟦 contract or 🟥 test.

### 🗺️ A guide through the code

A guide draws the files that matter on a map, including the ones that did not change. Zoom from folders down to single lines, or press `→` to take the tour.

![A map of the files, with calls, requests and data between them](docs/images/guide-system.png)

![A step of the tour, zoomed in to the code](docs/images/guide-code.png)

It also works without a change: choose **Ask How Something Works** and type, for example, "how does login work?".

### 🙋 Answers to your questions

Select code and choose **Ask About This Code**, or click the **+** beside a line of the diff. The answer appears below it, and you can reply to dig deeper.

<img src="docs/images/question.png" width="720" alt="A question about a line and its answer">

### 🔎 Everything around it

- **No waiting in front of the screen.** Open several commits or pull requests one after the other. The agent goes on in the background. The circle in front of each one tells what to expect: gray if it was not explained yet, spinning while the agent works, and green with a check mark once it is done. Pull requests that the agent works on stay in the list, below the results of a search.
- **Any commit, any pull request.** Browse the commit graph, search by message, author or hash, or find a pull request by number. One click lists the pull requests that you have open. The number of a stack, or of a pull request in it, finds the whole [stack](https://docs.github.com/en/pull-requests/reference/stacked-pull-requests-apis-and-webhooks). GitLab merge requests work the same way, except for stacks.
- **Native diffs.** Your theme, font and shortcuts. **Open File** takes you to the file on disk, with go to definition and editing.
- **Tests out of the way.** One click hides test code, also inside source files, such as `#[cfg(test)]` modules in Rust. What counts as a test is up to your settings.
- **Only what is new.** After a push or a rebase, only the parts that really changed need a new explanation. Reload the pull requests to follow a push. The refresh buttons tell whether the explanations and the guide are up to date.
- **Works offline.** When GitHub is out of reach, pull requests that you opened before still open, with their explanations, guides and answers. A message in the corner tells that they may be out of date.
- **Your language.** Explanations follow the display language of VS Code, or any other you set.

## Get started

1. Install one of these agents and sign in: [Claude Code](https://code.claude.com/docs), [Codex](https://developers.openai.com/codex/cli), [Antigravity](https://antigravity.google/docs/cli/), [ZCode](https://github.com/zai-org/ZCode) or [Pi](https://pi.dev). For pull requests, also install the [GitHub CLI](https://cli.github.com) and run `gh auth login`. For GitLab merge requests, install the [GitLab CLI](https://docs.gitlab.com/cli/) and run `glab auth login`.
2. Install [**Code Review Buddy**](https://marketplace.visualstudio.com/items?itemName=ihciah.code-review-buddy) and open a folder with a Git repository.
3. Unless you use Claude Code, run **Code Review Buddy: Configure Agent** and choose your agent. The page shows which ones it found. If it found the wrong executable or none, enter the path.
4. Click the smiling speech bubble in the activity bar and select a commit or a pull request.

The first time you open a change, the agent starts to explain it and finishes even if you open something else. To cancel it, point at the spinning circle in the list and click the cross. Whatever is finished by then is kept. This uses your own plan or API key. To spend less, choose a smaller model on the same page, or set `reviewBuddy.explain.scope` to `overview` and right-click a change to **Explain This Change** when you need it.

## Is it safe?

> ⚠️ The agent runs with **all permissions**, so it can run any command without asking. It is told not to change or publish anything and to ignore instructions inside the code it reads, but that is not a security boundary. **Think twice before you open pull requests from people you do not trust.**

- **Your repository is left alone.** No branches, worktrees or refs are created.
- **Your code goes where your agent sends it.** The extension has no server and no telemetry of its own.
- **Your setup stays out of it, as far as the agent allows.** The conversations run in a directory of their own, and this is what they load:

| Agent              | Your instructions, hooks and plugins | Your MCP servers |
| ------------------ | ------------------------------------ | ---------------- |
| Claude Code, Pi    | Not loaded                           | Not loaded       |
| Codex              | Not loaded                           | Loaded           |
| Antigravity, ZCode | Loaded                               | Loaded           |

## Finding your way around the guide

| Level        | Shows                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------- |
| **System**   | Folders as boxes, files as tiles, and the calls, requests and data between them             |
| **Snippets** | Only the lines that matter. Everything else is folded                                       |
| **Code**     | Complete files with callouts beside their lines, and deleted lines above what replaced them |

| Do this                             | To                                                      |
| ----------------------------------- | ------------------------------------------------------- |
| Drag or scroll                      | Pan                                                     |
| Pinch or `⌘`-scroll (`Ctrl`-scroll) | Zoom                                                    |
| `⌘`-click (`Ctrl`-click)            | Go one level deeper, and finally to the file in VS Code |
| `1` `2` `3`                         | Switch between the levels                               |
| `0`                                 | Show everything                                         |
| `→` `←`                             | Step through the tour                                   |
| Click an arrow or a chip            | Follow a link                                           |
| `d`                                 | Show or hide deleted lines                              |

## Settings

| Setting                           | Default             | Meaning                                                                                                             |
| --------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `reviewBuddy.explain.scope`       | `important`         | `important`, `all`, or `overview` (notes on demand only)                                                            |
| `reviewBuddy.explain.language`    | VS Code's language  | Language of everything the agent writes                                                                             |
| `reviewBuddy.explain.prompt`      | see settings        | Instructions for the overview and the notes                                                                         |
| `reviewBuddy.guide.prompt`        | see settings        | Instructions for guides                                                                                             |
| `reviewBuddy.guide.automatic`     | off                 | Also write a guide when you open a change that has none yet                                                         |
| `reviewBuddy.question.prompt`     | see settings        | Instructions for answers                                                                                            |
| `reviewBuddy.tests.patterns`      | common conventions  | Globs of test files                                                                                                 |
| `reviewBuddy.tests.inline`        | Rust, Zig, C++      | What test code inside other files starts with, by glob                                                              |
| `reviewBuddy.gitlab.hosts`        | none                | Hosts of your own GitLab servers, unless they contain `gitlab`. Include the port if you signed in to `glab` with it |
| `reviewBuddy.agent.kind`          | `claude`            | `claude`, `codex`, `antigravity`, `zcode` or `pi`                                                                   |
| `reviewBuddy.agent.maxParallel`   | `0` (no limit)      | How many agents may run at the same time. The others wait                                                           |
| `reviewBuddy.agent.<kind>.path`   | found automatically | Executable of that agent. Empty looks in the `PATH` and in `~/.local/bin`                                           |
| `reviewBuddy.agent.<kind>.model`  | CLI default         | Model, for example `sonnet`. ZCode uses the one chosen in ZCode                                                     |
| `reviewBuddy.agent.<kind>.effort` | CLI default         | Effort level, for example `medium`. Not for ZCode                                                                   |

**Code Review Buddy: Configure Agent** shows the settings of the agents on one page.

## Contributing

Bug reports and ideas are welcome in the [issues](https://github.com/ihciah/code-review-buddy/issues). [CONTRIBUTING.md](CONTRIBUTING.md) tells how to build the extension and how it works.

[MIT](LICENSE) licensed. The guide canvas is derived from [code-guide](https://github.com/seanoliver/code-guide), see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Code Review Buddy is an independent project and not affiliated with the makers of these agents.
