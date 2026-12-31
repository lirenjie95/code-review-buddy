# Contributing

## Development

```bash
npm install
npm run watch      # then press F5 in VS Code
npm test
npm run lint && npm run typecheck
npm run package    # builds a .vsix, install it with:
code --install-extension code-review-buddy-*.vsix
```

```
src/core      Pure logic: diff parsing, gaps, graph layout, resolving guides
src/adapters  git, gh, glab and the agents
src/review    Review workflow, prompts, cache
src/ui        VS Code views, editors and commands
src/webview   The commit graph, the guide canvas and the agent page
```

`media/logo.png` is rendered from `docs/images/logo.svg` at 256 × 256, because the Marketplace does not accept SVG.

## How explanations are produced

```
hunks   = parse(git diff base head)          # id = hash(path + function + content)
missing = hunks in scope without a note, or an outdated overview
if nothing was ever explained: run automatically
elif missing:                  wait for "Refresh Explanations"
if guides are automatic and there never was one: write it, too

run: wait if as many agents as allowed are running
     write a source snapshot and hunks.diff into a private directory
     continue the review's session with the agent, or start one
     the agent reads the files itself and returns { overview, notes by hunk id }
     a note can quote the line it starts at; line numbers are derived from that
```

- **Refreshing is incremental.** Hunks are identified by content, so a push or a rebase only affects the hunks that really changed. The same conversation continues, which keeps the prompt cache warm.
- **Sessions are kept apart.** Every review has its own working directory and its own conversation. Questions share it, so they wait while explanations or a guide are being written. Different reviews run at the same time.
- **What is on screen does not matter to the agent.** A review that is no longer shown finishes its work, and then its snapshot is deleted. `Reviews` holds all of them, `ReviewController` the one on screen.
- **Nothing that is known gets lost.** `PullRequests` remembers the revisions of every pull request it loaded. If loading fails for whatever reason, it returns those and the user gets a warning. Explanations are only replaced by new ones, so they survive an agent that fails or is stopped.
- **The repository is left alone.** Snapshots are written with a private index. No worktree, branch, ref or `FETCH_HEAD` is created. Pull request commits are fetched as unreferenced objects.
- **The agent neither draws the guide nor states where notes and callouts belong.** It quotes the code, and every quote is looked up in the reviewed version. A callout of a guide is left out if its quote is not found. A note stays, next to the note before it or at the first changed line.

## How test code is hidden

```
tests = files that match reviewBuddy.tests.patterns
      + blocks that start with a pattern of reviewBuddy.tests.inline
      + hunks that the agent calls tests

base on screen = base, with the changed lines of tests taken from head
```

VS Code cannot hide lines, but it folds what did not change. Therefore, the left side of the diff shows changed test code the way it is in the new version. The right side stays as it is, so notes and line numbers match. Whatever has no clear end is not hidden, because a reviewer must not miss code.

## Adding an agent

Each file in `src/adapters/agents` translates between one CLI and the `Agent` interface: how to start or continue a session, and how to read its answer, steps and session id from the JSON lines it prints.

1. Add the agent to `registry.ts`, and its options to the settings in `package.json`. The configuration page picks it up from there.
2. If the CLI can enforce a JSON schema while the agent uses tools, pass it on. Otherwise use `answerAsText`, which puts the schema into the system prompt and checks the answer.
3. Turn off the user's own instructions, hooks, plugins and MCP servers where the CLI allows it, and update the table in the README.
4. Add a transcript to `test/agents.test.ts`.

## Releasing

Run the [Release](https://github.com/ihciah/code-review-buddy/actions/workflows/release.yml) workflow on the default branch:

| Input        | Default | Meaning                                                                          |
| ------------ | ------- | -------------------------------------------------------------------------------- |
| `bump`       | `minor` | Which part of the version to increase: `minor`, `major` or `patch`               |
| `publish`    | on      | Publish to the VS Code Marketplace. Otherwise, there is only a GitHub release    |
| `prerelease` | off     | Offer it only to users who switched to pre-releases, and mark the GitHub release |

```
check:       the same checks as CI
version:     bump the version, build the .vsix, push the commit and the tag
github:      create the GitHub release with that .vsix
marketplace: publish that .vsix, unless turned off
```

- The Marketplace only knows `major.minor.patch`, so a pre-release takes a version of its own: after the pre-release 0.3.0, the next release is 0.3.1, 0.4.0 or 1.0.0.
- If `github` or `marketplace` fails, choose **Re-run failed jobs**. It hands out the same package. If an earlier job fails, nothing was released: start the workflow again.
- No token is stored. The Marketplace trusts `release.yml` in this repository through a [Trusted Publishing](https://code.visualstudio.com/api/working-with-extensions/publishing-extension) policy of the publisher.
