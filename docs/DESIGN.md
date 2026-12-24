# Claude session control: design, version 2

Phases 1 and 2 are built: the plugin is in [`plugin/`](../plugin). A third page, the weekly plan usage, came later: see [USAGE.md](USAGE.md). The controls were first tried with a throwaway plugin on 24 Dec 2026 (see Phase 0). The [mockup](mockup.html) uses made-up data and shows the plan, not every detail of what was built.

## 中文摘要（先读这里）

1. **在控制哪个？** 面板长在会话里，只对“本会话”动手。顶上一直写着项目名和会话名。
2. **别的会话呢？** 大视图里能看它的团队、改它的策略。要停它的成员，先在应用的会话列表里点开那个会话。
3. **按项目定策略。** 每个项目有自己的角色、干活方式和上限。角色可以加、改、删。
4. **子代理我管不了，对吗？** 不全对。应用自带的“后台任务”窗格现在就能看、能停。这个面板再加上：发消息、换模型、定规矩。撤不回的是已经做完的事。
5. **怎么合并？** 仅此会话 > 项目 > Claude Code 默认。留空就是默认，插件不碰。
6. **有 swarm 吗？** 没有叫这个名字的模式。桌面应用里能用的是子代理和流程脚本。agent teams（实验性）最像，但只在终端里有。
7. **插件还是服务器？** 只做插件，不开服务器。
8. **云端呢？** 这一版不做，以后可以把同一份策略导出过去。Managed Agents 要 API key，另外收费，也管不到这台电脑上的会话。
9. **强制和嘱咐分开标。** 插件能拦住或改掉一次启动，但不能逼会话去派人。模型和人数上限是强制；先后顺序、到量清空只是嘱咐，面板用计数告诉你照没照做。
10. **换主会话的模型。** 面板不会换，只告诉你应用的菜单在哪，由你自己换。
11. 一共两个屏幕加一张确认单。四个取舍已定，写在文末。
12. **做好了，也实测过。** 第 1、2 期已写成插件。24 Dec 2026 在桌面应用的两个测试会话里实测：定模型、限人数和层数、只读、停止、发消息、中途换模型、提醒检查、压缩、先记录再清空、两个会话共用一份策略，都有效。还没试的写在 Phase 1 and 2。

## The seven answers

**1. Which project, which chat?** The panel is a pane inside the chat and acts only on *this chat*. A bar on top always shows project and chat title. The large view lists every chat by project; there you can see any chat's team and edit its strategy, and the bar inverts to say "Another chat". To stop its members, open that chat from the app's own list and act there. Every change first shows a sheet naming who changes.

**2. Per project.** Each project (a repository or a folder) has one strategy: its own roles, ways of working, limits. The screen opens on "only this chat"; "whole project" shows which running chats will change.

**3. "Sub-agents cannot be controlled by me, right?"** Partly they can. The app's own Background tasks pane already lets you watch and stop them. This panel adds: message one, change its model from its next request, and set the rules for how they start. You cannot undo its work, change its tools mid-run, or see inside a workflow.

**4. Merge.** Three layers per value: this chat only, then project, then Claude Code's default. Empty falls through. A chat can also say "back to default".

**5. Swarm.** No mode has that name. Claude Code has sub-agents, workflows (a script runs agents in phases), and agent teams (experimental; the terminal only, not the desktop app). Sub-agents and workflows run in the desktop app. This tool steers sub-agents and shows workflows.

**6. Plugin or server.** A plugin only. No server, nothing always running.

**7. Cloud and Managed Agents.** Not in this version. Managed Agents needs an API key, is billed apart from a claude.ai plan, and cannot reach chats on your computer.

## Screens

- **Now**: the main chat (model, effort, context); the team, with Stop on each running member; counts showing whether the strategy was followed; recent actions; commands you can use; what the project already has.
- **Team strategy**: ways of working, roles, limits, the words the chat will read. Every value shows its source: default, project, or this chat only.
- **What will happen**: a sheet before every change: old and new value, when it takes effect, enforced or asked. One click undoes it afterwards.

## The strategy

A plugin can refuse or change a start. It cannot make one happen. So each way has an enforced part and an asked part. All ways off: Claude decides.

| Way | Carried by | Enforced | Only asked |
|---|---|---|---|
| Build then review | sub-agents `builder`, `reviewer` | each role's model, effort, what it may do | review before saying "done" |
| Search in parallel | sub-agents `finder` | model, read-only, how many at once | when to split up |
| Two models discuss | sub-agents `thinker-a`, `thinker-b` | which two models, read-only | when, and how many rounds; the chat passes each answer to the other |

**Roles** belong to the project: name, what it does, model, effort, what it may do, context limit (100k at least). "Read only" has no editing tools and may run only the shell commands that Claude Code itself holds to be reads; with "run commands", not changing files is only asked.

**Everyone else.** Most starts name no role. One row sets their model, empty at first. It covers only Claude Code's built-in types. An agent that you or another plugin wrote keeps its own model unless you make it a role: in the trial, a row without this rule moved a hand-written Opus agent to Haiku. Starts are logged, not refused.

**Limits**, enforced: how many at once, how deep. A project with a strategy starts at 4 at once and 1 deep; without one, Claude Code's default applies (64 and 3). Asked: at what size the chat records and clears itself; Claude Code's own compaction stays as the safety net.

**If the chat ignores it.** A refused start returns with the reason. If the chat names another model, the strategy wins and the log says "asked Opus, got Sonnet". For the asked part the pane shows counts ("files changed 3 times, 2 reviewed") and a Remind button.

## How a strategy is stored

In Claude Code's own storage for the plugin, not in the repository: one entry per project, and one per chat that has exceptions. Each is a flat list of values, so one value can change, fall through or be undone without touching the others. Two chats that save at the same moment do not overwrite each other: the second save is made again on top of the first.

```json
{
  "way.review": "on",
  "role.builder.name": "Builder",
  "role.builder.model": "sonnet",
  "role.builder.effort": "high",
  "role.reviewer.name": "Reviewer",
  "role.reviewer.model": "opus",
  "role.reviewer.tools": "run",
  "role._others.model": "haiku",
  "limit.atOnce": "4",
  "limit.depth": "1",
  "limit.room": "150k",
  "note": "Your own line, added to what the chat is told."
}
```

**Merge rule.** A set value replaces the one below; nothing is joined. `"default"` in a chat's file means Claude Code's default. If the project has an agent file with a role's name, that file decides everything but the model. Removing a role also turns off the ways that need it; running members finish, and later starts under that name count as no role. Managed settings win.

## How each control takes effect

Tried on 24 Dec 2026 in the desktop app, Claude Code 2.1.355: first with a throwaway plugin, then with the finished one in two chats of one project. **Works** = seen working there. † = read only in the plugin's type file, not in the public docs, so it may change.

| Control | How | When | Tried | Limit |
|---|---|---|---|---|
| Role model | `agent.spawn` rewrites the start | next start | Works: asked Opus, ran on the role's Haiku | running members keep theirs |
| Everyone else | same, built-in types only | next start | Works | forks keep the main chat's model |
| Role effort, tools | role registered for the chat † | next start; a new role from the chat's next turn | Works: low effort sent; a read-only member could run `ls`, and its `touch` was refused | what a command may do is Claude Code's own judgement; a running member keeps what it started with |
| Role context limit | same † | while it runs | Works: with 100k set, it compacted itself three times; the last counts seen before each were 66k, 55k and 61k | 100k is the lowest value; it compacts before the number, not at it |
| At once, depth | `agent.spawn` refuses with a reason | next start | Works, also for three starts in one message; the chat read the reason. A chat's own exception (1 instead of 2) held too | |
| The check itself fails | the start is refused, and the reason says how to go on | next start | Works | if the plugin is not loaded, nothing is checked |
| Ways, your own line | a note added to the chat †, again after compacting or a change | next request | Works; it arrives as "from the plugin, not from the user". A section in the chat's instructions was tried first and dropped: a running chat did not see it before compacting | asked only |
| Remind | a prompt from the plugin that says you pressed it | at once, or after the step under way | Works: the chat had the change reviewed, and the count went up | |
| Stop a member | the stop tool † | at once | Works | finished work stays; the chat is told "stopped by Claude", so the panel adds a note that you did it |
| Message a member | `$.session.send` | its next step | Works: it did what the message asked | waits until the command it is running ends; it may not follow, or not say who asked |
| A member's model | `turn.step` † | its next request | Works | its cache starts over (57k tokens written again in the trial) |
| Main chat model, effort | the app's own menus (Cmd+Shift+I, Cmd+Shift+E) | when you pick there | Not needed | the panel never switches; new chats may start with it too |
| Compact | the plugin runs `/compact` | between turns | Works; the direct call † is refused in the desktop app | detail is lost |
| Record, then clear | the chat is asked to write a handoff and clear itself; the next conversation is told where to read on | between turns | Works, by the button and at the context limit (asked at 109k with 100k set) | asked only; a clear stops background work |
| Put a command in the message box | `$.prompt.fill` | at once | Works | you press Enter |
| Another chat's strategy | the stored strategy its plugin reads | its next start | Works: set and undone from a different chat | no member actions from outside |
| Open another chat beside this one | the app's own split-view tool † | at once | Partly: the app answered, but that chat was already on screen | the app may ask you first |
| Workflow members | `agent.spawn` may change model and prompt † | next start | Not tried | counted only, except that a read-only role stays read-only; the app's Background tasks pane can stop a workflow |
| Plan limits | none | | | show only |

**The member list forgets.** Claude Code drops finished members from its list after a while, so the panel keeps its own record of names, models and results.

## Tech

- One plugin, installed for the user so every local chat loads it. No server, no database, no model calls.
- Data: Claude Code's own storage for the plugin, and its per-session files, which are only read. Names and numbers only: never message text, keys, or another chat's task text.

## Rejected

- **Local web page on a server** (version 1): a second place to look, and it has no way into a running chat.
- **Acting on another chat from outside, for now**: that chat's plugin would obey orders while you are not in it, and a wrong stop cannot be undone. See phase 3.
- **One mode per project; a "fixed workflow" switch**: work mixes ways; a workflow has no stop button yet.
- **A global role list or a fourth layer**: copy from another project instead.
- **The plugin switching the main model**: it could skip the app's confirm.

## Phases

- **0. Proof**: done on 24 Dec 2026, except the parts below. A throwaway plugin ran in one test chat. Every control tried works; two had to be done another way (compacting, and the "everyone else" rule).
  - The pane works by hand in the desktop app: the user used its select, input, buttons and large view, and each press reached the plugin. The Stop button itself was not pressed by hand; the same call, made by the plugin, stopped a member.
  - Not tried: opening a chat that is not on screen, "record, then clear", workflow members, the terminal and VS Code.
- **1. See and set**, **2. Act here**: done on 24 Dec 2026, in [`plugin/`](../plugin). Every action was run in the desktop app through the plugin's own code, and the panel is tested on the desktop, terminal and VS Code element sets.
  - Changed from the plan: the ways are told by a note, not by a section in the chat's instructions; read-only roles may run reading commands; two thinkers have no shared file, the chat passes their answers on; undo leaves alone what another chat changed since.
  - Not tried live: opening a chat that is not on screen, workflow members, a real terminal or VS Code window.
- **3. Later**: acting on another chat from the large view, once orders are proven and a month passes with no wrong-chat mistake; workflows as a way; the strategy in the repository for cloud chats; export for Managed Agents.

## Decided

Answered by the user on 24 Dec 2026.

1. **Stopping a member of another chat from the large view**: not at first; you open that chat and stop it there.
   在大视图里停别的会话的成员：先不做，自己点开那个会话再停。
2. **The chat names another model for a role**: the strategy wins, and it is logged.
   会话自己给角色点了别的模型：以策略为准，并记一笔。
3. **A chat skipped the review**: the pane shows the count and a Remind button; nothing is sent by itself.
   会话跳过了检查：显示计数，等你点“提醒”。
4. **First limits for a project with a strategy**: 4 at once, 1 deep.
   写了策略的项目，起步上限：同时 4 个、只 1 层。
