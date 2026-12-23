# claude-session-control

See and steer your own Claude Code chats: which project, which chat, which model, how full its context is, and how it puts together a team of sub-agents.

**Status: design only.** There is nothing to install yet. The design is open for discussion before any code is written.

- [Design](docs/DESIGN.md) (starts with a short summary in Chinese)
- [Clickable mockup](docs/mockup.html): download it and open it in a browser. All data in it is made up.
- [Discussions](../../discussions): questions, ideas, and what you would want to control

## The problem

- You have many chats over many projects, and it is hard to tell which one runs on which model, or which one is close to full.
- A chat can start its own sub-agents. You see little of them, and the rules for starting them live only in what you typed.
- Settings are spread over files, commands and menus, and it is not clear which one won.

## The idea

- Pick a project, pick a chat, see its team, act on it.
- Write down once, per project, how a chat should build a team: which roles, which models, how they work together. Anything you leave out stays Claude Code's own default.
- Every value says where it came from and when a change takes effect. What cannot be changed is shown, not offered.

## 中文

这个项目想做一件事：让你看清并控制自己的 Claude Code 会话，包括哪个项目、哪个会话、用什么模型、上下文用了多少，以及它怎样组建子代理团队。

目前只有设计稿，还没有可安装的东西。欢迎到 [Discussions](../../discussions) 讨论，中文英文都可以。

---

Not affiliated with or endorsed by Anthropic. "Claude" and "Claude Code" are Anthropic's names.
