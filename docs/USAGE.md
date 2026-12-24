# Usage page: design

A third tab in the panel, after "Now" and "Team strategy". It shows this week's plan usage and keeps every week from the day the plugin is installed. Numbers in the sketches are made up.

## 中文摘要

1. 面板多一个“用量”页：本周两个百分比和重置时间，下面是过去每一周。
2. Claude 自己不留过去的数据，所以从装上插件那天开始记，之前的补不回来。
3. 用 Claude 时，回答后和大约每小时读一次。会话休眠或关掉后不读。
4. 每周的结果是重置前最后一次读到的数，旁边写着什么时候读的。之后的用量没有算进去。
5. 只存在这台电脑上，不会自动删。大视图里可以移除某一周。

## The page

```
[Now] [Team strategy] [Usage]       All chats and projects

This week                              read 14:05  [Refresh]
All models  ████████████░░░░░░░░  62%
Fable       ████████░░░░░░░░░░░░  41%
Resets Thu 08:00, in 2 d 3 h.

Past weeks              All models  Fable  Last read
17–24 Dec  ████████░░          82%    64%  Thu 07:52
10–17 Dec  █████████░          91%    77%  Thu 07:55
3–10 Dec   █████░░░░░          55%    30%  Mon 21:40
Use after the last reading is not counted.
Read after an answer and about once an hour while a chat runs,
not while it sleeps or is closed. Kept on this computer only,
since 24 Dec. [All weeks]
```

```
[现在] [团队策略] [用量]               所有会话和项目

本周用量                              14:05 读的  [刷新]
所有模型  ████████████░░░░░░░░  62%
Fable     ████████░░░░░░░░░░░░  41%
周四 08:00 重置，还有 2 天 3 小时。

过去几周                所有模型  Fable  最后读取
12/17–12/24  ████████░░      82%    64%  周四 07:52
12/3–12/10   █████░░░░░      55%    30%  周一 21:40
最后一次读取之后的用量没有算进去。
用 Claude 时，回答后和大约每小时读一次。会话休眠或关掉后不读。
只存在这台电脑上，从 12 月 24 日开始记。  [所有周]
```

- The usage is the account's, not a chat's. On this tab the top bar says "All chats and projects" in place of the project and chat title, also when another chat is on show.
- The side pane shows the 8 newest past weeks, with "All models" and the newest model window. "All weeks" opens the large view: every week, as many model windows as fit (a line says how many more there are), and "Remove…" on each past week.
- In the large view this tab hides the chat list and uses the full width.
- A past week has one bar, for all models. A bar turns to the warning colour from 90%. Dates and times are local; a week is named by the 7 days that end at its reset.

## Rules

**A week.** A week is a reset time. A reading joins the stored week whose reset is within 1 hour of its own; if there is none, it opens a new week. Weeks are never merged, and nothing closes a week.

- **This week** is the week of the newest reading, if its reset is still ahead. Every other week is listed under Past, newest reset first.
- **Inside a week** the last reading wins, also when it is lower than the one before.
- **Reset moved, reset early, another account:** a new week opens and the old one keeps its last reading. Two weeks overlap when each began (`from`) before the other's reset. A past week that overlaps any other is marked "overlaps another week". This is worked out when drawing, not stored. The plugin cannot tell the three cases apart, and rows carry no account: the plan's name is not reliable and the account's id is not open to a plugin.
- **Around the reset:** a reading whose reset is past, or less than 1 minute away, is ignored.

**Windows.** A reading is a list of windows: label, whole percent, reset time.

- Id: the text after the last "·" of the label (the whole label if there is none), in lower case. It is `all` only when it holds the word "all", 所有 or 全部. `all` is shown in the panel's own words; any other window under its own text.
- A window is taken when its label says it is weekly ("week", 周), when its reset is more than 6 hours ahead, or when the week it would join already holds its id. So a 5-hour window is never stored. Source B names its kind, so its weekly number is always taken. A window without a reset time is skipped.
- Of two windows with the same id where one is named weekly, the other is left out.
- Two taken windows with the same id in one reading: neither is saved. A model window that is new has "—" in earlier weeks; one that is gone has "—" from then on.

**Reading.** Two sources, one shape.

- **A, the desktop app's usage tool** (`get_usage`): all windows. Used when the tool is listed and the person's rules do not deny it; the call puts no question on screen.
- **B, the plugin's own measure** (`session.measure`, kind `seven_day`): `all` only. Used where A is missing or denied: the terminal, VS Code.
- Every open chat looks every 15 seconds, on the timer the plugin already runs. A reading by A is **due** when A last saved 60 minutes ago or more, when the reset is 1 to 10 minutes away and A saved nothing inside those 10 minutes, or when the newest week ended 2 minutes ago or more and A has not saved since. A's last save is kept as `read` in `usage:lease`; B never changes it. Opening the tab reads when the newest is 5 minutes old; Refresh when it is 1 minute old.
- Of many chats, one reads: the chat that first sets `usage:lease` by compare-and-set. A claim holds for 2 minutes. The hour counts from A's last save, so a chat that claims and then closes loses nothing. A save or a failure ends the claim. A try that saves nothing, for any reason, counts as failed: the next waits 10 minutes, 2 minutes when the reset is under 10 minutes away, 60 minutes when limits do not apply. Refresh does not wait.
- The desktop app puts an idle chat to sleep: after about half an hour, or sooner when the computer is short of memory. Nothing is read then. So A also reads a second after a chat's turn ends, when its last save is 10 minutes old or more, and as soon as a chat wakes when a reading is due.
- B takes no lease. It saves `all` only when the newest saved `all` is 60 minutes old, or when the reset is 1 to 10 minutes away and no `all` was saved inside those 10 minutes. It never holds back a Fable reading. An idle chat reads nothing through B, and where only B works the page says "Read after an answer, about once an hour." / "有新回答时读，大约每小时一次。" A run without a person in it (`claude -p`, a child run) never reads.
- Nothing runs while no chat is open or the computer sleeps. The "Last read" column is how that shows: it is the time of the week's all-models number. A model number read more than an hour before it gets "*" and a line below: "* Fable read Mon 09:10" / "* Fable 是周一 09:10 读的".

## What is stored

In the plugin's own store, on this computer: `usage:lease` and one entry `usage:weeks`, saved by compare-and-set and made again on top of another chat's save. Times are milliseconds. About 120 bytes a week; nothing is ever trimmed. A stored value this version cannot read is never written over: the try counts as failed. Fields and weeks it does not know are kept as they are. Times ahead of the clock count for nothing.

```json
{ "v": 1,
  "names": { "all": "Weekly · all models", "fable": "Weekly · Fable" },
  "weeks": [{ "reset": 1798617600000, "from": 1798020000000,
    "w": { "all": { "p": 82, "at": 1798617120000 }, "fable": { "p": 64, "at": 1798617120000 } } }] }
```

`from` is the week's first reading. `names` holds each id's newest label. `usage:lease` is `{ "by", "until", "read", "failed", "why" }`: who reads now, until when, when A last saved, when the last try failed, and whether there are no plan limits at all.

**Remove.** Large view only, past weeks only: "Remove…" opens the confirm sheet. "Remove the week 3–10 Dec from the history? It cannot be brought back." / "把 12/3–12/10 这一周从记录里移除？移除后找不回来。" There is no button that deletes everything.

## States

| State | When | English | 中文 |
|---|---|---|---|
| Empty | no week stored | No reading yet. It comes within a minute. | 还没有读到，一分钟内会有。 |
| No past week | only this week stored | Each week is listed here once it has ended. Claude itself keeps no past weeks. | 每周结束后会列在这里。Claude 自己不保留过去几周的数据。 |
| New week | newest week's reset has passed | New week, not read yet. | 新的一周，还没读到。 |
| Stale | this week's reading is over 2 h old | the "read" time in the warning colour | “读的”时间变成警告色 |
| Failed | the last try failed | Could not read at 14:05. Showing 13:02. | 14:05 没读到，显示的是 13:02 的。 |
| No limits | the tool says limits do not apply | This sign-in has no plan limits (an API key or another provider). | 这个登录方式没有套餐额度（API key 或其他服务商）。 |
| Partial | only source B here | Fable: only the desktop app shows this number. | Fable：只有桌面应用能读到这个数。 |
| Overlap | see "A week" | overlaps another week (reset time changed, or another account) | 和另一周重叠（重置时间变了，或换了账号） |

In "New week" the week just ended is already the first row under Past. In "Failed", "No limits" and "Partial" everything stored stays on show; "Partial" adds the last Fable number of this week and its time, if there is one.

## Tests

1. Week rule: same reset joins; a reset 2 hours off opens a week; an early reset; two accounts in turn; a lower reading wins; the overlap mark stays after the old reset has passed.
2. Around the reset: a reading with a past reset, and one 30 seconds before it, change nothing; a 0% reading for the next reset opens the new week and leaves the old number.
3. Windows: English and Chinese labels give the same ids; an unknown model becomes its own id and never `all`; "Small" is not `all`; two `all` windows save neither; a 5-hour window is never stored, also 5 h 1 min ahead, or when it ends within an hour of the weekly reset.
4. Due: 59 and 60 minutes; the last 10 minutes read once; an idle chat reads on the timer until it sleeps; a turn's end reads after 10 minutes; a child run and `claude -p` never do.
5. Lease: two chats at the same tick make one reading; a claim that is never followed by a save runs out after 2 minutes; a failed try waits 10 minutes; Refresh does not.
6. Sources: a denied tool falls to B; B does not save while A's reading is fresh; B's save leaves Fable and its time alone; the "*" line.
7. Every state, on the desktop, terminal and VS Code element sets, 60 columns wide, in both languages; the top bar on this tab; 8 rows in the pane, all in the large view.
8. Remove: one week goes, the others stay; a save from another chat at the same moment is not lost.
9. By hand in the desktop app. Seen on 24 Dec 2026: a reading on the timer, on waking and after an answer; one in the mode that asks, with no question; an odd row and unknown fields kept. Not seen yet: the page on screen; the history after a plugin update; a week's end; the 5-hour window's real label.

## Left out, and why

- **Tokens per project.** Another unit that cannot be matched to the percentages, a save on every turn, and twice the page. Transcripts keep the counts, so it can be added later without loss.
- **Days inside a week, a week's peak.** Not asked for. This means weeks recorded now will never have them.
- **"How much of the week has passed".** A second percentage beside the first; the time to the reset says it.
- **Export, and a button that deletes everything.** Export was not asked for. Deleting all would wipe good weeks to cure one mixed-in week; Remove takes one week.
- **The 5-hour window, usage credits, a warning in the band above the message box.** Not weekly history. Weeks from before installing: no source has them.
