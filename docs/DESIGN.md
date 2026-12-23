# Claude session control: design, version 2

Draft. Nothing is built. The [mockup](mockup.html) uses made-up data.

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
11. 一共两个屏幕加一张确认单。动工前先做半天验证。文末 4 个问题，回 A 或 B 就行。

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
| Two models discuss | two sub-agents, one shared file | which two models | when, and how many rounds |

**Roles** belong to the project: name, what it does, model, effort, what it may do, context limit. "Read only" cannot run commands, so no tests; with "run commands", not changing files is only asked.

**Everyone else.** Most starts name no role. One row sets their model, empty at first. They are logged, not refused.

**Limits**, enforced: how many at once (default 64), how deep (default 3). Asked: at what size the chat records and clears itself; Claude Code's own compaction stays as the safety net.

**If the chat ignores it.** A refused start returns with the reason. If the chat names another model, the strategy wins and the log says "asked Opus, got Sonnet". For the asked part the pane shows counts ("files changed 3 times, 2 reviewed") and a Remind button.

## Strategy file

One file per project, in the plugin's own data folder, not the repository. A chat's exceptions sit in a second file of the same shape.

```json
{
  "ways": { "review": true, "search": true },
  "roles": {
    "builder":  { "does": "Changes code.", "model": "sonnet", "effort": "high" },
    "reviewer": { "does": "Checks a change.", "model": "opus", "tools": "run" },
    "finder":   { "does": "Searches files.", "model": "haiku", "tools": "read" }
  },
  "others": { "model": "" },
  "limits": { "atOnce": 4, "depth": 1, "noRole": "log", "clearAt": "150k" }
}
```

**Merge rule.** A set value replaces the one below; nothing is joined. `"default"` in a chat's file means Claude Code's default. If the project has an agent file with a role's name, that file decides everything but the model. Removing a role also turns off the ways that need it; running members finish, and later starts under that name count as no role. Managed settings win.

## How each control takes effect

Expected, not yet run; phase 0 proves it. † = read only in the plugin's type file, not in the public docs.

| Control | How | When | Limit |
|---|---|---|---|
| Role model; everyone else | `agent.spawn` rewrites the start | next start | running members keep theirs; forks ignore it |
| Role effort, tools, context limit | role registered for the chat † | next start | read-only means no commands |
| At once, depth, no role | `agent.spawn` refuses with a reason | next start | if the check fails, the start is refused and the reason says how to turn it off; if the plugin is not loaded, nothing is |
| Ways, your note | a note added to the running chat †; in a new chat's instructions † | next request | asked only; may be blocked on a Team or Enterprise sign-in |
| Stop a member | the stop tool † | at once | finished work stays |
| Message a member | `$.session.send` | its next step | it may not follow |
| A member's model | `turn.step` † | its next request | its cache starts over |
| Main chat model, effort | the app's own menus (Cmd+Shift+I, Cmd+Shift+E) | when you pick there | the panel never switches; new chats may start with it too |
| Compact; record, then clear | plugin †; the chat is asked to clear itself | between turns | asked only; a clear stops background work |
| Another chat's strategy | the file its plugin reads | its next start | no member actions from outside |
| Open another chat | you click it in the app's list | at once | no link to an open chat is documented |
| Workflow members, plan limits | none | | show only; the app's Background tasks pane can stop a workflow |

## Tech

- One plugin, installed for the user so every local chat loads it. No server, no database, no model calls.
- Data: small JSON files and Claude Code's own per-session files. Names and numbers only: never message text, keys, or another chat's task text.

## Rejected

- **Local web page on a server** (version 1): a second place to look, and it has no way into a running chat.
- **Acting on another chat from outside, for now**: that chat's plugin would obey orders while you are not in it, and a wrong stop cannot be undone. See phase 3.
- **One mode per project; a "fixed workflow" switch**: work mixes ways; a workflow has no stop button yet.
- **A global role list or a fourth layer**: copy from another project instead.
- **The plugin switching the main model**: it could skip the app's confirm.

## Phases

- **0. Proof** (half a day, one test chat): the pane draws selects, inputs and the large view; `agent.spawn` rewrites and refuses, and the reason reaches the chat; a failing plugin refuses; a registered role's effort, tools and context limit hold; the note reaches a running chat; the member list is complete; stop, message and model change work; whether the pane may use the app's split-view tool to open another chat.
- **1. See and set**: both screens, the sheet, undo, the strategy enforced, starts logged.
- **2. Act here**: member actions, context actions, counts, Remind.
- **3. Later**: acting on another chat from the large view, once orders are proven and a month passes with no wrong-chat mistake; workflows as a way; the strategy in the repository for cloud chats; export for Managed Agents.

## Questions for you

Answer A or B. A is recommended.

1. Stop a member of another chat from the large view? **A**: not at first; you open that chat and stop it there. **B**: from the start.
   在大视图里直接停别的会话的成员？**A**：先不做，自己点开那个会话再停。**B**：一开始就做。
2. The chat itself names a model for a role. **A**: the strategy wins, and it is logged. **B**: the chat's choice wins.
   会话自己给某个角色点了别的模型。**A**：以策略为准，并记一笔。**B**：以会话为准。
3. A chat skipped the review. **A**: show the count and a Remind button. **B**: the plugin reminds it by itself.
   会话跳过了检查。**A**：显示计数，等你点“提醒”。**B**：插件自己提醒。
4. First limits for a project with a strategy. **A**: 4 at once, 1 deep. **B**: Claude Code's default.
   写了策略的项目，起步上限。**A**：同时 4 个、只 1 层。**B**：用 Claude Code 的默认（64 个、3 层）。
