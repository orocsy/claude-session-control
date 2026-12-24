# claude-session-control

A Claude Code plugin that shows you the sub-agents of a chat, lets you act on them, and holds each project to a team strategy you set once.

[中文说明在下面](#中文)

- **See**: who is running, on which model and effort, how much context each one uses, and whether the strategy was followed.
- **Act**: stop a sub-agent, send it a message, or move it to another model while it works. Compact the chat, or have it record its progress and clear itself.
- **Usage**: this week's plan usage for all models and for Fable, and every past week since you installed it. Claude itself keeps no past weeks.
- **Set once per project**: which roles there are, which model each one runs on, how many may run at once, how deep they may nest, and how they work together. One chat can have its own exceptions. Anything you leave out stays Claude Code's default.

Every change shows what it will do before it does it, and says whether it is enforced or only asked of the model.

## Install

In a terminal session of Claude Code:

```
/plugin install session-control --marketplace orocsy/claude-session-control
```

From a shell:

```bash
claude plugin install session-control --marketplace orocsy/claude-session-control
```

In the desktop app: **+** next to the message box → **Plugins** → **Add marketplace** → `orocsy/claude-session-control` → add `session-control`.

It needs a Claude Code version with function hooks for plugins; it was built and tested on 2.1.355. A plugin runs code on your machine with your permissions, so read it first: it is all in [`plugin/hooks`](plugin/hooks).

## Use

| Type this | To |
| --- | --- |
| `/control` | open the panel beside the chat |
| `/control all` | open the large view with all your chats |
| `/strategy` | print the strategy in force and where each value comes from |

Start with **Team strategy**, turn on one way of working (for example *Build then review*), press **See what will happen**, then **Apply**. A chat that is running follows it from its next sub-agent on.

### What is enforced, and what is asked

| Setting | How it holds |
| --- | --- |
| Model of a role, effort, tools, context limit | Enforced when a sub-agent starts |
| How many at once, how deep, no role allowed or not | Enforced: a start over the limit is refused, and the chat is told why |
| Read-only role | Enforced: no editing tools, and only shell commands that Claude Code itself holds to be reads |
| Ways of working, your own line, "record and clear" | Asked: the chat is told, and the panel counts whether it did it |

Good to know:

- "Everyone else" covers the built-in agent types only. Agents you wrote yourself keep their own model, unless you make a role with the same name.
- Workflow agents are counted but not limited.
- If the plugin cannot read your strategy, it refuses new sub-agents rather than letting them run without your limits. Turning the plugin off lifts that.
- Usage is read after an answer and about once an hour while a chat runs. The desktop app puts idle chats to sleep, and nothing is read then. The Fable number comes from the desktop app; in a terminal alone you see all models only.
- Changing the main chat's own model is left to the app and its own confirmation.

## What it stores

Your strategies, your language choice, the weekly plan usage (percentages and times, kept until you remove a week), and one small record per chat (title, project folder, model, token counts, the state of its sub-agents) so that the large view can show your other chats. No task text, messages or code. Everything stays on your machine, in Claude Code's plugin storage. Records of chats not used for 60 days are removed.

## Development

```bash
claude plugin validate plugin
claude plugin test plugin
```

- [Design and what was tried](docs/DESIGN.md)
- [Clickable mockup](docs/mockup.html): download it and open it in a browser. All data in it is made up.
- [Discussions](../../discussions): questions, ideas, and what you would want to control. Chinese or English.

## 中文

这个 Claude Code 插件让你看清一个会话开了哪些子代理，能直接管它们，还能给每个项目定一套“怎样组队”的策略。

- **看**：谁在跑、用什么模型和力度、上下文用了多少、有没有照策略做。
- **管**：停掉某个子代理、给它发消息、中途换模型；压缩会话，或让会话先记录进度再清空。
- **用量**：本周“所有模型”和 Fable 各用了多少，以及装上之后的每一周。Claude 自己不保留过去几周。
- **定一次，全项目照做**：有哪些角色、各用什么模型、最多同时几个、最多几层、怎样配合。单个会话可以有例外。没填的就按 Claude Code 默认。

每次改动，先告诉你会发生什么，你确认了才生效；也会写清楚哪些是强制的，哪些只是“告诉模型”。

**安装**

终端里的 Claude Code：

```
/plugin install session-control --marketplace orocsy/claude-session-control
```

桌面版：消息框旁边的 **+** → **Plugins** → **Add marketplace** → 填 `orocsy/claude-session-control` → 添加 `session-control`。

**使用**

- `/control`：在会话旁边打开面板
- `/control all`：打开大图，看所有会话
- `/strategy`：列出现在生效的策略，以及每一项来自哪里

第一次用：点“团队策略”，打开一种配合方式，点“看看会发生什么”，再点“应用”。正在跑的会话，从下一个子代理开始照做。

**它存什么**：策略、语言、每周用量（百分比和时间，一直保留，可以按周移除），以及每个会话的一小份状态（标题、项目文件夹、模型、用量、子代理状态）。不存任务内容、消息或代码。全部留在你自己的电脑上，60 天没用的会话记录会自动删掉。

---

Not affiliated with or endorsed by Anthropic. "Claude" and "Claude Code" are Anthropic's names.
