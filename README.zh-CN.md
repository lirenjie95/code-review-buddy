<p align="center">
  <img src="media/logo.png" width="128" alt="Code Review Buddy">
</p>

<h1 align="center">Code Review Buddy</h1>

<p align="center">
  <b>先看懂改动，再下判断。</b><br>
  在 VS Code 原生 diff 编辑器里，让你的 coding agent 就在代码旁边讲解 commit 和 pull request。
  支持 Claude Code、Codex、Antigravity、ZCode 和 Pi。
</p>

<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=ihciah.code-review-buddy"><img src="https://vsmarketplacebadges.dev/version-short/ihciah.code-review-buddy.svg" alt="商店版本"></a>
  <a href="https://marketplace.visualstudio.com/items?itemName=ihciah.code-review-buddy"><img src="https://vsmarketplacebadges.dev/installs-short/ihciah.code-review-buddy.svg" alt="安装量"></a>
  <a href="https://github.com/ihciah/code-review-buddy/actions/workflows/ci.yml"><img src="https://github.com/ihciah/code-review-buddy/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/ihciah/code-review-buddy/blob/HEAD/LICENSE"><img src="https://img.shields.io/github/license/ihciah/code-review-buddy" alt="许可证"></a>
</p>

<p align="center">
  <a href="https://github.com/ihciah/code-review-buddy/blob/HEAD/README.md">English</a> · <b>简体中文</b>
</p>

![讲解显示在对应代码下方，并标出风险](docs/images/notes.png)

_图中的演示提交给支付加上了重试。讲解指出：每次重试都会生成新的幂等键，顾客可能被重复扣款。_

## 它能做什么

### 💬 讲解就在代码旁边

讲解显示在对应代码的下方，说明改了什么，并在必要时说明为什么改、可能出什么问题。另有一份总览解释整个变更。

每段讲解都标有风险等级：🔴 高、🟡 中、🔵 低。颜色会显示在代码左侧，高和中还会标在滚动条上，一眼就知道该先看哪里。风险旁边还会标出这段代码的类别：🟩 核心、🟪 支撑、⬜ 胶水代码、🟦 接口契约、🟥 测试。

### 🗺️ 带你走一遍代码

导览把相关文件画成一张地图，没有改动的文件也包括在内。可以从文件夹一路放大到代码行，也可以按 `→` 逐步浏览。

![文件地图，以及文件之间的调用、请求和数据流向](docs/images/guide-system.png)

![导览中的一步，放大到代码](docs/images/guide-code.png)

没有变更时也能用：选择 **Ask How Something Works**，输入“登录是怎么工作的”之类的问题。

### 🙋 随时提问

选中代码后选择 **Ask About This Code**，或点击 diff 行号旁的 **+**。回答显示在代码下方，可以继续追问。

<img src="docs/images/question.png" width="720" alt="针对一行代码的提问和回答">

### 🔎 其他

- **不用守着等**：可以接连打开多个 commit 或 pull request，agent 会在后台继续。每一项前面的圆圈表示状态：灰色是还没讲解过，转圈是正在进行，绿色加对号是已经完成。正在处理的 pull request 会一直留在列表里，排在搜索结果之后。
- **任意 commit 和 pull request**：浏览提交图，按提交信息、作者或哈希搜索，或者按编号查找 pull request，也可以一键列出自己 open 的 pull request。输入 stack 的编号，或其中任意一个 pull request 的编号，都能找到整个 [stack](https://docs.github.com/en/pull-requests/reference/stacked-pull-requests-apis-and-webhooks)。
- **原生 diff**：沿用你的主题、字体和快捷键。点 **Open File** 进入磁盘上的文件，可以跳转定义和编辑。
- **隐藏测试**：一键隐藏测试代码，包括写在源文件里的测试，例如 Rust 的 `#[cfg(test)]` 模块。哪些算测试可以在设置里调整。
- **只讲解新内容**：推送新提交或 rebase 之后，只有真正变化的部分需要重新讲解。刷新 pull request 列表即可跟进新的推送，刷新按钮会显示讲解和导览是否已是最新。
- **断网也能看**：连不上 GitHub 时，之前打开过的 pull request 连同讲解、导览和回答仍然可以打开，右下角会提示内容可能不是最新。
- **使用你的语言**：讲解默认跟随 VS Code 的显示语言，也可以单独设置。

## 开始使用

1. 安装以下任意一个 agent 并登录：[Claude Code](https://code.claude.com/docs)、[Codex](https://developers.openai.com/codex/cli)、[Antigravity](https://antigravity.google/docs/cli/)、[ZCode](https://github.com/zai-org/ZCode) 或 [Pi](https://pi.dev)。如果要看 pull request，还需要安装 [GitHub CLI](https://cli.github.com) 并运行 `gh auth login`。
2. 安装 [**Code Review Buddy**](https://marketplace.visualstudio.com/items?itemName=ihciah.code-review-buddy)，打开一个包含 Git 仓库的文件夹。
3. 如果用的不是 Claude Code，运行 **Code Review Buddy: Configure Agent** 选择你的 agent。页面会列出检测到的 agent；没检测到或检测到的不是你想用的，可以自己填写路径。
4. 点击活动栏里的笑脸气泡图标，选择一个 commit 或 pull request。

第一次打开某个变更时，agent 会自动开始讲解，切到别的变更也会继续完成。想中途取消，把鼠标移到列表里转动的圆圈上，点出现的叉即可，已经完成的部分会保留。消耗的是你自己的套餐或 API 额度。想节省用量，可以在同一页面换成更小的模型，或者把 `reviewBuddy.explain.scope` 设为 `overview`，需要时再右键某处改动选择 **Explain This Change**。

## 安全吗

> ⚠️ Agent 以**全部权限**运行，可以不经询问执行任何命令。它被要求不修改、不发布任何内容，并忽略代码中的指令，但这不构成安全边界。**打开不受信任的人提交的 pull request 前请三思。**

- **不改动你的仓库**：不创建分支、worktree 或 ref。
- **代码只会发往你的 agent 连接的服务**：扩展自身没有服务器，也没有遥测。
- **在 agent 允许的范围内，不受你的配置影响**：会话在独立目录中运行，加载情况如下：

| Agent              | 你的指令、hooks 和插件 | 你的 MCP 服务器 |
| ------------------ | ---------------------- | --------------- |
| Claude Code、Pi    | 不加载                 | 不加载          |
| Codex              | 不加载                 | 加载            |
| Antigravity、ZCode | 加载                   | 加载            |

## 导览操作

| 层级         | 内容                                                     |
| ------------ | -------------------------------------------------------- |
| **System**   | 文件夹是方框，文件是卡片，箭头表示调用、请求和数据流向   |
| **Snippets** | 只显示关键行，其余折叠                                   |
| **Code**     | 完整文件，标注在对应行旁边，删除的行显示在替换它的行上方 |

| 操作                          | 效果                                  |
| ----------------------------- | ------------------------------------- |
| 拖动或滚动                    | 平移                                  |
| 双指捏合或 `⌘`（`Ctrl`）+滚动 | 缩放                                  |
| `⌘`（`Ctrl`）+点击            | 进入下一级，最后打开 VS Code 里的文件 |
| `1` `2` `3`                   | 切换层级                              |
| `0`                           | 显示全图                              |
| `→` `←`                       | 逐步导览                              |
| 点击箭头或标签                | 跟随连线                              |
| `d`                           | 显示或隐藏删除的行                    |

## 设置

| 设置项                              | 默认值         | 含义                                                              |
| ----------------------------------- | -------------- | ----------------------------------------------------------------- |
| `reviewBuddy.explain.scope`         | `important`    | `important`、`all`（全部）或 `overview`（只写总览，讲解按需生成） |
| `reviewBuddy.explain.language`      | 跟随 VS Code   | Agent 输出的语言                                                  |
| `reviewBuddy.explain.prompt`        | 见设置页       | 总览和讲解的要求                                                  |
| `reviewBuddy.guide.prompt`          | 见设置页       | 导览的要求                                                        |
| `reviewBuddy.guide.automatic`       | 关闭           | 打开还没有导览的变更时，自动写一份导览                            |
| `reviewBuddy.question.prompt`       | 见设置页       | 回答的要求                                                        |
| `reviewBuddy.tests.patterns`        | 常见约定       | 测试文件的 glob 规则                                              |
| `reviewBuddy.tests.inline`          | Rust、Zig、C++ | 其他文件里的测试代码以什么开头，按 glob 配置                      |
| `reviewBuddy.agent.kind`            | `claude`       | `claude`、`codex`、`antigravity`、`zcode` 或 `pi`                 |
| `reviewBuddy.agent.maxParallel`     | `0`（不限制）  | 最多同时运行几个 agent，其余排队等待                              |
| `reviewBuddy.agent.<kind>.path`     | 自动查找       | 该 agent 的可执行文件，留空则在 `PATH` 和 `~/.local/bin` 中查找   |
| `reviewBuddy.agent.claude.settings` | 无             | Claude Code 的附加设置文件，见下文                                |
| `reviewBuddy.agent.<kind>.model`    | CLI 默认值     | 模型，例如 `sonnet`。ZCode 使用 ZCode 里选定的模型                |
| `reviewBuddy.agent.<kind>.effort`   | CLI 默认值     | effort 级别，例如 `medium`。ZCode 不支持                          |

**Code Review Buddy: Configure Agent** 在一个页面里集中显示各 agent 的设置。

### 在 Claude Code 里使用其他模型

只要服务商提供兼容 Anthropic 的 API，且模型支持工具调用，Claude Code 就能使用。如果你的 `~/.claude/settings.json` 已经配置好了，无需任何操作。如果只想在 review 时使用，把配置单独写进一个文件，例如 `~/.claude/review.json`，然后在上述页面的 **Settings** 中选择它：

```json
{
  "env": {
    "ANTHROPIC_BASE_URL": "https://api.example.com/anthropic",
    "ANTHROPIC_AUTH_TOKEN": "your-api-key",
    "ANTHROPIC_MODEL": "model-name"
  }
}
```

这个文件优先于你自己的设置，页面上的 **Model** 又优先于文件里的模型。密钥只保存在这个文件里，不会进入 VS Code 的设置。

## 参与贡献

欢迎在 [issues](https://github.com/ihciah/code-review-buddy/issues) 反馈问题和想法。构建方法和实现原理见 [CONTRIBUTING.md](CONTRIBUTING.md)。

以 [MIT](LICENSE) 许可证发布。导览画布派生自 [code-guide](https://github.com/seanoliver/code-guide)，见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。Code Review Buddy 是独立项目，与上述 agent 的开发方无关。
