// Every text a person or the chat reads, in both languages.

import type { Layers, Limit, Pending, Scope, Source } from './plan'
import { MODELS, OTHERS, inForce, isEmpty, roleIds, saved, shown, waysOn } from './plan'

export type Lang = 'zh' | 'en'

const zh = {
  title: '会话控制',
  now: '现在',
  plan: '团队策略',
  usage: '用量',
  uScope: '所有会话和项目',
  uThis: '本周用量',
  uRead: '{0} 读的',
  uAll: '所有模型',
  uResets: '{0} 重置，还有 {1}。',
  uDays: '{0} 天 {1} 小时',
  uHours: '{0} 小时 {1} 分钟',
  uMinutes: '{0} 分钟',
  uPast: '过去几周',
  uLast: '最后读取',
  uNot: '最后一次读取之后的用量没有算进去。',
  uHow: '用 Claude 时，回答后和大约每小时读一次。会话休眠或关掉后不读。只存在这台电脑上，从 {0} 开始记。',
  uHidden: '窗口拉宽后还能看到另外 {0} 个模型。',
  uHowOwn: '有新回答时读，大约每小时一次。只存在这台电脑上，从 {0} 开始记。',
  uWeeks: '所有周',
  uForget: '移除…',
  uForgetTitle: '把 {0} 这一周从记录里移除？',
  uForgetEnd: '重置时间：{0}。',
  uForget1: '移除后找不回来。',
  uForgetGo: '移除',
  uForgot: '已移除 {0}。',
  uEmpty: '还没有读到，一分钟内会有。',
  uEmptyOwn: '还没有读到。这里要等会话下一次回答后才有。',
  uNoPast: '每周结束后会列在这里。Claude 自己不保留过去几周的数据。',
  uNew: '新的一周，还没读到。',
  uFailed: '{0} 没读到，显示的是 {1} 的。',
  uFailedNone: '{0} 没读到，过一会儿再试。',
  uNone: '这个登录方式没有套餐额度（API key 或其他服务商）。',
  uPartial: 'Fable 等单个模型：只有桌面应用能读到这些数。',
  uOverlap: '和另一周重叠（重置时间变了，或换了账号）',
  uOlder: '* {0}（{1}）是 {2} 读的',
  uFresh: '刚刚读过。',
  uBusy: '正在读，马上就好。',
  uNoRefresh: '这里没有桌面应用的读数，会话下次回答后更新。',
  here: '本会话',
  other: '另一个会话',
  goHere: '回到本会话',
  openAll: '所有会话',
  refresh: '刷新',
  lang: 'English',
  otherLine: '你在看另一个会话。这里能看它的团队、改它的策略。要停成员、发消息、压缩，请到那个会话里操作。',
  openBeside: '在旁边打开',
  opened: '已请应用打开。',
  projectLine: '你在改整个项目“{0}”的策略。在跑的会话都会变：{1}。',
  projectLineNone: '你在改整个项目“{0}”的策略。下次在这个项目里开会话时生效。',
  busy: '运行中',
  idle: '空闲',
  waiting: '等你回答',
  stopped: '已停止',
  running: '在跑',
  done: '已完成',
  failed: '出错',
  noPlugin: '这个会话里没有加载这个插件，只能看到名字和状态。',
  noChats: '还没有别的会话。',
  lead: '主会话',
  model: '模型',
  effort: '思考强度',
  context: '上下文',
  notYet: '还没有数据',
  contextOf: '{0}k，到 {1} 会嘱咐它清空',
  contextPlain: '{0}k，没有设上限',
  changeModel: '换模型…',
  changeEffort: '换强度…',
  compact: '压缩…',
  clear: '记录后清空…',
  team: '团队（子代理）',
  teamSum: '{0} 个在跑，同时最多 {1} 个',
  noTeam: '现在没有成员。',
  noRole: '没选角色',
  noTask: '任务内容不显示（不是本会话）',
  more: '更多…',
  less: '收起',
  stop: '停止…',
  message: '给它发消息…',
  memberModel: '换它的模型…',
  ended: '已经结束，不能再改。已做的事不会撤回。',
  followed: '策略有没有被照做',
  kStarts: '启动了 {0} 次，其中 {1} 次没选角色。',
  kHeld: '按策略换过模型 {0} 次，拒绝过 {1} 次。',
  kReview: '有 {0} 轮改了文件，其中 {1} 轮之后有检查。（用命令改的文件不算在内）',
  kWorkflow: '流程启动过 {0} 次。流程里的成员这里看不到，请用应用自带的“后台任务”。',
  noPlan: '没有写策略：只计数，不比较。',
  remind: '提醒它…',
  log: '最近的动作',
  extra: '命令和已有的设置',
  commands: '可以直接用的命令',
  fill: '放进输入框',
  setup: '这个项目里已经有的（只看）',
  setupAgents: '代理文件 {0} 个：{1}。同名角色用这个文件，策略只换它的模型。',
  setupAgentsNone: '没有代理文件。',
  setupWorkflows: '流程脚本 {0} 个。',
  cModel: '换主会话的模型，新开的会话也会默认用它',
  cCompact: '压缩上下文',
  cClear: '清空会话（不会先记录）',
  cControl: '打开这个面板',
  cAll: '打开大视图，看所有会话',
  cStrategy: '用文字列出本会话生效的策略',
  scopeQ: '这份策略管谁',
  scopeProject: '整个项目',
  scopeChat: '只这一个会话',
  scopeHint: '这里只写这个会话的例外。没写的跟随项目，项目也没写的就是 Claude Code 的默认。',
  srcDefault: '默认',
  srcProject: '项目',
  srcChat: '仅此会话',
  changed: '未应用',
  ways: '一起干活的方式',
  waysNone: '全部关着，就是 Claude 自己决定。',
  way_review: '先做后查',
  way_review_d: '改了文件后，让另一个成员检查，看过再说完成。',
  way_review_h: '强制：两个角色的模型和权限。嘱咐：先做再查的顺序。',
  way_search: '并行查找',
  way_search_d: '要翻很多文件时，同时派几个便宜的帮手去找，主会话只看结论。',
  way_search_h: '强制：模型、只读、同时几个。嘱咐：什么时候该分头找。',
  way_debate: '双模型讨论',
  way_debate_d: '遇到设计上的决定，让两个不同的模型讨论，给出一个答案。',
  way_debate_h: '强制：两个模型各是谁。嘱咐：什么时候讨论、讨论几轮。',
  on: '开',
  off: '关',
  turnOn: '打开',
  turnOff: '关掉',
  roles: '角色',
  rolesHint: '每个项目有自己的角色。没填的跟随上一层。',
  r_builder: '施工',
  r_reviewer: '检查',
  r_finder: '查找',
  'r_thinker-a': '讨论甲',
  'r_thinker-b': '讨论乙',
  r_tester: '测试',
  r_designer: '设计',
  r_writer: '文档',
  rd_builder: '按要求改代码。要动文件时用。',
  rd_reviewer: '检查别人的改动，自己不改。改完之后用。',
  rd_finder: '在很多文件里找东西，只带回结论。',
  'rd_thinker-a': '就设计问题提出方案，并回应对方。',
  'rd_thinker-b': '挑方案的毛病，并提出改法。',
  rd_tester: '跑测试，报告哪里不过。改完之后用。',
  rd_designer: '出界面和交互的方案，不写代码。',
  rd_writer: '写和更新说明文档。',
  f_model: '模型',
  f_effort: '思考强度',
  f_tools: '能做什么',
  f_window: '上下文上限',
  t_all: '可以改文件',
  t_run: '能跑命令，不能用改文件的工具',
  t_read: '只读',
  toolsHint: '“只读”只能跑读取类的命令，所以不能跑测试。“能跑命令”时，命令本身仍可能改文件，不改只是嘱咐。',
  windowHint: '上下文上限最低 100k，成员会在到达之前自己压缩。',
  edit: '改名字和说明',
  editDone: '完成',
  remove: '删除',
  byFile: '由代理文件 {0} 决定',
  inProject: '在项目里定义',
  name: '名字',
  desc: '它做什么、什么时候用',
  addRole: '添加角色',
  template: '从哪开始',
  blank: '自己写',
  add: '添加',
  needName: '先写名字。',
  tooMany: '角色太多了，先删掉一个。',
  others: '其他成员（没选角色）',
  othersHint:
    '大多数启动都不选角色。留空就不动它们。只管 Claude Code 自带的类型：你自己写的代理保持原来的模型，“分叉”出来的成员跟主会话用同一个模型。',
  limits: '上限',
  l_atOnce: '同时最多几个',
  l_depth: '最多几层（成员再派成员）',
  l_noRole: '没选角色就启动的',
  l_room: '上下文到多少就记录并清空',
  d_model: '跟主会话',
  d_effort: '跟主会话',
  d_tools: '全部工具',
  d_window: 'Claude Code 定',
  d_atOnce: '{0}',
  d_depth: '{0}',
  d_noRole: '放行',
  d_room: '不设',
  n_log: '只记录',
  n_refuse: '拒绝',
  optDefault: '默认（{0}）',
  optProject: '跟随项目（{0}）',
  optBack: '回到默认（{0}）',
  enforced: '强制',
  asked: '嘱咐',
  words: '写给会话的话',
  wordsHint: '这段话会交给会话。它是嘱咐，会话可能不照做。',
  wordsNone: '（没有额外的话。Claude 按自己的方式组队。）',
  wordsOwn: '补一句你自己的话',
  use: '用这句话',
  drop: '去掉',
  pending: '{0} 项改动还没应用',
  discard: '放弃',
  review: '看看会发生什么',
  sheetPlan: '会发生什么',
  cancel: '取消',
  apply: '应用',
  affects: '会变的会话：{0}。已停止的会话下次打开时生效。',
  affectsNone: '现在没有别的会话在跑。下次在这个项目里开会话时生效。',
  affectsChat: '只改这一个会话：{0}。想让整个项目都这样，请先切到“整个项目”。',
  kept: '写在插件自己的数据里，不进代码仓库。应用后可以一键撤销。',
  cAdd: '添加角色“{0}”',
  cRemove: '删除角色“{0}”',
  cName: '角色“{0}”的名字',
  cDesc: '角色“{0}”的说明',
  cField: '角色“{0}”的{1}',
  cOthers: '其他成员的模型',
  nothing: '没有',
  wWay: '下一次请求起。',
  wRole: '下次启动这个角色时；新加的角色从会话下一轮起能用。正在跑的成员不变。',
  wRemove: '正在跑的成员会做完。',
  wOthers: '下次没选角色的启动起。会话自己点名别的模型时，以策略为准，并记一笔。',
  wLimit: '下一次启动起。超出的启动会被拒绝，并把原因告诉会话。',
  wRoom: '每一步都检查。到了就嘱咐会话先记录再清空。',
  wNote: '下一次请求起。',
  stopTitle: '停止“{0}”？',
  stop1: '它会立刻停下。已经做完的改动不会撤回。',
  stop2: '面板会告诉主会话是你停的。它仍可能再派一个。',
  stopGo: '停止',
  messageTitle: '给“{0}”发消息',
  message1: '它手头的命令跑完后才会读到。它可以不照做。',
  message2: '这不能让它跳过权限确认。',
  messageHint: '写一句话，按回车或点发送',
  send: '发送',
  modelTitle: '换“{0}”的模型',
  model1: '从它的下一次请求起生效。',
  model2: '它的缓存要重来一次，会多花一次读入的钱。',
  model3: '只改这一个成员。想以后都这样，请改策略。',
  switchTo: '换成 {0}',
  mainModelTitle: '换主会话的模型',
  mainModel1: '面板不会换。请用应用的模型菜单（桌面应用按 Cmd+Shift+I），或者自己输入 /model。',
  mainModel2: '新开的会话可能也会用它。',
  mainEffortTitle: '换主会话的思考强度',
  mainEffort1: '面板不会换。请用应用的思考强度菜单（桌面应用按 Cmd+Shift+E），或者自己输入 /effort。',
  mainOnly: '只想让帮手用别的模型？到“团队策略”里改，不用动主会话。',
  gotIt: '知道了',
  compactTitle: '压缩上下文',
  compact1: '把前面的对话缩成一段摘要。会话正忙时，等这一轮结束再做。',
  compact2: '细节会丢。想保住细节，请用“记录后清空”。',
  clearTitle: '记录后清空',
  clear1: '先让会话把进度写进交接文件，再清空。',
  clear2: '清空会停掉它后台在跑的东西，所以会先等成员结束。',
  remindTitle: '提醒会话先检查',
  remind1: '给会话发一句话：上一处改动还没检查，请先让检查角色看过。',
  remind2: '会话空闲时，这会让它开始新的一轮。它可能不照做。',
  yes: '确定',
  undo: '撤销',
  undoLine: '上一次策略改动已应用。',
  tApplied: '已应用。',
  tUndone: '已撤销，改回原样。',
  tUndonePart: '已撤销。有几项后来被别的会话改过，没有动。',
  tEnded: '{0} 已经结束了。',
  tGone: '那个会话已经不在了，回到本会话。',
  tFirst: '先应用或放弃还没生效的改动。',
  tStopped: '已停止“{0}”。',
  tSent: '已发给“{0}”。',
  tModel: '“{0}”从下一次请求起用 {1}。',
  tFilled: '命令已放进输入框。你按回车才会发送。',
  tBoxNone: '没能放进输入框。请自己输入 {0}。',
  tBoxBusy: '输入框里已有内容，没有动它。请自己输入 {0}。',
  tCompact: '已排队：这一轮结束后压缩。',
  tClear: '已让它记录，写完就清空。',
  tRemind: '已提醒。',
  tFailed: '没有成功：{0}',
  tEmpty: '先写一句话。',
  eStart: '{0} 启动，用 {1}。',
  eChanged: '{0} 启动：会话要 {1}，按策略给了 {2}。',
  eNoRole: '有一次启动没选角色，已记录。',
  eAtOnce: '拒绝了一次启动：已经有 {0} 个在跑（上限 {1}）。',
  eDepth: '拒绝了一次启动：超过 {0} 层。',
  eRefused: '拒绝了一次没选角色的启动。',
  eWorkflow: '一个流程启动了。',
  ePlan: '策略改了 {0} 项（{1}）。',
  eUndo: '撤销了上一次策略改动。',
  eStop: '你停止了“{0}”。',
  eMessage: '你给“{0}”发了一句话。',
  eModel: '你把“{0}”换成 {1}。',
  eCompact: '你要求压缩上下文。',
  eClear: '你让它记录后清空。',
  eRemind: '你提醒它先检查。',
  eRoom: '上下文超过 {0}，已嘱咐它记录后清空。',
  band: '团队 {0} 个在跑',
  bandPlan: '策略：{0}',
  open: '打开',
  untitled: '未命名会话',
  sep: '、',
}

const en: Record<keyof typeof zh, string> = {
  title: 'Session control',
  now: 'Now',
  plan: 'Team strategy',
  usage: 'Usage',
  uScope: 'All chats and projects',
  uThis: 'This week',
  uRead: 'read {0}',
  uAll: 'All models',
  uResets: 'Resets {0}, in {1}.',
  uDays: '{0} d {1} h',
  uHours: '{0} h {1} min',
  uMinutes: '{0} min',
  uPast: 'Past weeks',
  uLast: 'Last read',
  uNot: 'Use after the last reading is not counted.',
  uHow: 'Read after an answer and about once an hour while a chat runs, not while it sleeps or is closed. Kept on this computer only, since {0}.',
  uHidden: 'A wider window shows {0} more models.',
  uHowOwn: 'Read after an answer, about once an hour. Kept on this computer only, since {0}.',
  uWeeks: 'All weeks',
  uForget: 'Remove…',
  uForgetTitle: 'Remove the week {0} from the history?',
  uForgetEnd: 'Reset: {0}.',
  uForget1: 'It cannot be brought back.',
  uForgetGo: 'Remove',
  uForgot: 'Removed {0}.',
  uEmpty: 'No reading yet. It comes within a minute.',
  uEmptyOwn: 'No reading yet. Here it comes with the next answer in the chat.',
  uNoPast: 'Each week is listed here once it has ended. Claude itself keeps no past weeks.',
  uNew: 'New week, not read yet.',
  uFailed: 'Could not read at {0}. Showing {1}.',
  uFailedNone: 'Could not read at {0}. It tries again later.',
  uNone: 'This sign-in has no plan limits (an API key or another provider).',
  uPartial: 'Fable and other single models: only the desktop app shows these numbers.',
  uOverlap: 'overlaps another week (reset time changed, or another account)',
  uOlder: '* {0} ({1}) read {2}',
  uFresh: 'Read just now.',
  uBusy: 'Being read right now.',
  uNoRefresh: "The app's reading is not here; this updates with the next answer in the chat.",
  here: 'This chat',
  other: 'Another chat',
  goHere: 'Back to this chat',
  openAll: 'All chats',
  refresh: 'Refresh',
  lang: '中文',
  otherLine:
    'You are looking at another chat. Here you can see its team and change its strategy. To stop a member, send a message or compact, act in that chat itself.',
  openBeside: 'Open beside',
  opened: 'Asked the app to open it.',
  projectLine: 'You are changing the strategy of the whole project "{0}". Running chats change too: {1}.',
  projectLineNone:
    'You are changing the strategy of the whole project "{0}". It applies to the next chat opened here.',
  busy: 'Working',
  idle: 'Idle',
  waiting: 'Waiting for you',
  stopped: 'Stopped',
  running: 'running',
  done: 'finished',
  failed: 'failed',
  noPlugin: 'This plugin is not loaded in that chat, so only its name and state are known.',
  noChats: 'No other chats yet.',
  lead: 'Main chat',
  model: 'Model',
  effort: 'Effort',
  context: 'Context',
  notYet: 'nothing yet',
  contextOf: '{0}k; asked to clear at {1}',
  contextPlain: '{0}k; no limit set',
  changeModel: 'Change model…',
  changeEffort: 'Change effort…',
  compact: 'Compact…',
  clear: 'Record, then clear…',
  team: 'Team (sub-agents)',
  teamSum: '{0} running, at most {1} at once',
  noTeam: 'No members now.',
  noRole: 'No role',
  noTask: 'Task text is not shown (not this chat)',
  more: 'More…',
  less: 'Less',
  stop: 'Stop…',
  message: 'Message it…',
  memberModel: 'Change its model…',
  ended: 'It has ended and cannot be changed. What it did stays.',
  followed: 'Was the strategy followed?',
  kStarts: 'Starts: {0}; with no role: {1}.',
  kHeld: 'Models changed by the strategy: {0}. Starts refused: {1}.',
  kReview:
    'Turns that changed files: {0}; reviewed afterwards: {1}. (Files changed by shell commands are not counted.)',
  kWorkflow: "Workflows started: {0}. Their members are not listed here; use the app's own Background tasks.",
  noPlan: 'No strategy: counts only, nothing to compare.',
  remind: 'Remind it…',
  log: 'Recent actions',
  extra: 'Commands and what is already set up',
  commands: 'Commands you can use',
  fill: 'Put in message box',
  setup: 'Already in this project (show only)',
  setupAgents:
    'Agent files: {0} ({1}). A role of the same name uses the file; the strategy changes only its model.',
  setupAgentsNone: 'No agent files.',
  setupWorkflows: 'Workflow scripts: {0}.',
  cModel: "Change the main chat's model; new chats start with it too",
  cCompact: 'Compact the context',
  cClear: 'Clear the chat (does not record first)',
  cControl: 'Open this panel',
  cAll: 'Open the large view of all chats',
  cStrategy: "List this chat's strategy as text",
  scopeQ: 'Who this strategy is for',
  scopeProject: 'Whole project',
  scopeChat: 'Only this one chat',
  scopeHint:
    "Exceptions for this chat only. What you leave empty follows the project; what the project leaves empty is Claude Code's default.",
  srcDefault: 'Default',
  srcProject: 'Project',
  srcChat: 'This chat only',
  changed: 'not applied',
  ways: 'Ways of working together',
  waysNone: 'All off: Claude decides.',
  way_review: 'Build then review',
  way_review_d: 'After files change, another member checks the work before the chat says it is done.',
  way_review_h: "Enforced: each role's model and what it may do. Asked: the order.",
  way_search: 'Search in parallel',
  way_search_d:
    'When many files must be read, several cheap helpers look at once and the main chat reads only what they found.',
  way_search_h: 'Enforced: model, read-only, how many at once. Asked: when to split up.',
  way_debate: 'Two models discuss',
  way_debate_d: 'For a design decision, two different models discuss and give one answer.',
  way_debate_h: 'Enforced: which two models. Asked: when to discuss, and for how many rounds.',
  on: 'on',
  off: 'off',
  turnOn: 'Turn on',
  turnOff: 'Turn off',
  roles: 'Roles',
  rolesHint: 'Each project has its own roles. An empty field follows the layer above.',
  r_builder: 'Builder',
  r_reviewer: 'Reviewer',
  r_finder: 'Finder',
  'r_thinker-a': 'Thinker A',
  'r_thinker-b': 'Thinker B',
  r_tester: 'Tester',
  r_designer: 'Designer',
  r_writer: 'Writer',
  rd_builder: 'Changes code as asked. Use when files must change.',
  rd_reviewer: "Checks someone else's change and edits nothing. Use after a change.",
  rd_finder: 'Looks through many files and brings back only findings.',
  'rd_thinker-a': 'Proposes an answer to a design question and replies to the other thinker.',
  'rd_thinker-b': 'Finds what is wrong with a proposal and offers a fix.',
  rd_tester: 'Runs the tests and reports what fails. Use after a change.',
  rd_designer: 'Proposes screens and flows. Writes no code.',
  rd_writer: 'Writes and updates the docs.',
  f_model: 'Model',
  f_effort: 'Effort',
  f_tools: 'May do',
  f_window: 'Context limit',
  t_all: 'Change files',
  t_run: 'Run commands, no editing tools',
  t_read: 'Read only',
  toolsHint:
    '"Read only" runs only commands that read, so it cannot run tests. With "Run commands", a command can still change files; not doing so is only asked.',
  windowHint: 'The context limit is 100k at least. A member compacts itself before it gets there.',
  edit: 'Edit name and description',
  editDone: 'Done',
  remove: 'Remove',
  byFile: 'set by the agent file {0}',
  inProject: 'defined in the project',
  name: 'Name',
  desc: 'What it does, when to use it',
  addRole: 'Add a role',
  template: 'Start from',
  blank: 'Blank',
  add: 'Add',
  needName: 'Write a name first.',
  tooMany: 'Too many roles. Remove one first.',
  others: 'Everyone else (no role)',
  othersHint:
    'Most starts name no role. Leave this empty to leave them alone. Built-in types only: agents you wrote keep their own model, and a "fork" keeps the main chat\'s.',
  limits: 'Limits',
  l_atOnce: 'At most how many at once',
  l_depth: 'How deep (members starting members)',
  l_noRole: 'Starts with no role',
  l_room: 'Record and clear when context reaches',
  d_model: 'same as the chat',
  d_effort: 'same as the chat',
  d_tools: 'all tools',
  d_window: 'Claude Code decides',
  d_atOnce: '{0}',
  d_depth: '{0}',
  d_noRole: 'allow',
  d_room: 'not set',
  n_log: 'Log only',
  n_refuse: 'Refuse',
  optDefault: 'Default ({0})',
  optProject: 'Follow project ({0})',
  optBack: 'Back to default ({0})',
  enforced: 'enforced',
  asked: 'asked',
  words: 'Words for the chat',
  wordsHint: 'This text is given to the chat. It is asked, not enforced: the chat may not follow it.',
  wordsNone: '(No extra words. Claude builds its team its own way.)',
  wordsOwn: 'Add a line of your own',
  use: 'Use this line',
  drop: 'Remove',
  pending: '{0} change(s) not applied yet',
  discard: 'Discard',
  review: 'See what will happen',
  sheetPlan: 'What will happen',
  cancel: 'Cancel',
  apply: 'Apply',
  affects: 'Chats that change: {0}. Stopped chats follow when next opened.',
  affectsNone: 'No other chat is running. It applies to the next chat opened in this project.',
  affectsChat:
    'This changes one chat only: {0}. To make it the rule for the project, switch to "Whole project" first.',
  kept: "Saved in the plugin's own data, not in the code repository. One click undoes it afterwards.",
  cAdd: 'Add role "{0}"',
  cRemove: 'Remove role "{0}"',
  cName: 'Name of "{0}"',
  cDesc: 'Description of "{0}"',
  cField: '"{0}": {1}',
  cOthers: 'Model for everyone else',
  nothing: 'none',
  wWay: 'From the next request.',
  wRole: 'Next time this role starts; a new role from the next turn on. Running members keep theirs.',
  wRemove: 'Running members finish.',
  wOthers:
    'From the next start with no role. If the chat names another model, the strategy wins and it is logged.',
  wLimit: 'From the next start. A start over the limit is refused and the chat is told why.',
  wRoom: 'Checked at every step. Once over, the chat is asked to record and then clear.',
  wNote: 'From the next request.',
  stopTitle: 'Stop "{0}"?',
  stop1: 'It stops at once. What it already changed stays.',
  stop2: 'The panel tells the main chat that you stopped it. It may still start another.',
  stopGo: 'Stop',
  messageTitle: 'Message "{0}"',
  message1: 'It reads this once the command it is running ends. It may not follow it.',
  message2: 'This cannot make it skip a permission prompt.',
  messageHint: 'Write one line, then Return or Send',
  send: 'Send',
  modelTitle: 'Change the model of "{0}"',
  model1: 'Takes effect from its next request.',
  model2: 'Its cache starts over, so its context is paid for once more.',
  model3: 'Only this one member. To make it the rule, change the strategy.',
  switchTo: 'Switch to {0}',
  mainModelTitle: "Change the main chat's model",
  mainModel1:
    "The panel switches nothing. Use the app's model menu (Cmd+Shift+I in the desktop app), or type /model yourself.",
  mainModel2: 'New chats may use it too.',
  mainEffortTitle: "Change the main chat's effort",
  mainEffort1:
    "The panel switches nothing. Use the app's effort menu (Cmd+Shift+E in the desktop app), or type /effort yourself.",
  mainOnly:
    'Only want the helpers on another model? Change it under "Team strategy"; the main chat stays as it is.',
  gotIt: 'Got it',
  compactTitle: 'Compact the context',
  compact1:
    'The conversation so far becomes a short summary. If the chat is busy, this waits for the turn to end.',
  compact2: 'Detail is lost. To keep detail, use "Record, then clear".',
  clearTitle: 'Record, then clear',
  clear1: 'The chat first writes its progress to a handoff file, then clears.',
  clear2: 'A clear stops its background work, so it waits for its members first.',
  remindTitle: 'Remind the chat to review first',
  remind1:
    'Sends the chat one line: the last change is not reviewed yet; have the reviewer role check it first.',
  remind2: 'If the chat is idle, this starts a new turn. It may not follow.',
  yes: 'Go ahead',
  undo: 'Undo',
  undoLine: 'The last strategy change was applied.',
  tApplied: 'Applied.',
  tUndone: 'Undone. Back as it was.',
  tUndonePart: 'Undone. Values another chat changed since were left alone.',
  tEnded: '{0} has already ended.',
  tGone: 'That chat is gone. Back to this one.',
  tFirst: 'Apply or discard your open changes first.',
  tStopped: 'Stopped "{0}".',
  tSent: 'Sent to "{0}".',
  tModel: '"{0}" uses {1} from its next request.',
  tFilled: 'The command is in the message box. It is sent only when you press Return.',
  tBoxNone: 'It could not be put in the message box. Type {0} yourself.',
  tBoxBusy: 'The message box already holds text, so it was left alone. Type {0} yourself.',
  tCompact: 'Queued: it compacts when this turn ends.',
  tClear: 'Asked it to record; it clears when that is written.',
  tRemind: 'Reminded.',
  tFailed: 'That did not work: {0}',
  tEmpty: 'Write a line first.',
  eStart: '{0} started on {1}.',
  eChanged: '{0} started: the chat asked for {1}, the strategy gave {2}.',
  eNoRole: 'A start had no role. Logged.',
  eAtOnce: 'Refused a start: {0} already running (limit {1}).',
  eDepth: 'Refused a start: deeper than {0}.',
  eRefused: 'Refused a start with no role.',
  eWorkflow: 'A workflow started.',
  ePlan: 'Strategy: {0} change(s) ({1}).',
  eUndo: 'The last strategy change was undone.',
  eStop: 'You stopped "{0}".',
  eMessage: 'You sent "{0}" a line.',
  eModel: 'You moved "{0}" to {1}.',
  eCompact: 'You asked to compact the context.',
  eClear: 'You asked it to record, then clear.',
  eRemind: 'You reminded it to review first.',
  eRoom: 'Context passed {0}; asked it to record, then clear.',
  band: 'Team: {0} running',
  bandPlan: 'Strategy: {0}',
  open: 'Open',
  untitled: 'Untitled chat',
  sep: ', ',
}

export type Word = keyof typeof zh

const TABLE: Record<Lang, Record<Word, string>> = { zh, en }

export const isWord = (key: string): key is Word => Object.prototype.hasOwnProperty.call(zh, key)

/** The text under `key`, `{0}`, `{1}`... replaced in one pass, so a value is never read as a slot. */
export const say = (lang: Lang, key: Word, ...args: readonly (string | number)[]): string =>
  TABLE[lang][key].replace(/\{(\d)\}/g, (slot, n: string) => String(args[Number(n)] ?? slot))

/** A stored name or description: `@r_builder` is a text of this tool, anything else is the person's. */
export const said = (lang: Lang, value: string): string => {
  const key = value.startsWith('@') ? value.slice(1) : ''

  return isWord(key) ? say(lang, key) : value
}

const MODEL_NAMES: Record<string, string> = {
  fable: 'Fable',
  opus: 'Opus',
  sonnet: 'Sonnet',
  haiku: 'Haiku',
}

/** `claude-haiku-5-5` and `haiku` are one family; an id this tool does not know is its own. */
export const family = (model: string): string =>
  MODELS.find(name => model.toLowerCase().includes(name)) ?? model

/** "Haiku 5.5" from an id, "Haiku" from an alias. */
export const modelName = (model: string): string => {
  const known = MODEL_NAMES[family(model)]
  if (known === undefined) return model
  const version = /-(\d+)-(\d{1,2})(?!\d)/.exec(model)

  return version ? `${known} ${version[1]}.${version[2]}` : known
}

export type Defaults = { atOnce: number; depth: number }

export const srcWord = (src: Source): Word =>
  src === 'default' ? 'srcDefault' : src === 'project' ? 'srcProject' : 'srcChat'

const lastPart = (key: string): string => key.split('.').at(-1) ?? ''

/** What a key's empty value amounts to. */
export const defaultText = (lang: Lang, key: string, defaults: Defaults): string => {
  if (key.startsWith('way.')) return say(lang, 'off')
  const part = lastPart(key)
  const word = `d_${part}`
  if (!isWord(word)) return say(lang, 'nothing')
  if (part === 'atOnce') return say(lang, word, defaults.atOnce)

  return part === 'depth' ? say(lang, word, defaults.depth) : say(lang, word)
}

export const valueText = (lang: Lang, key: string, value: string, defaults: Defaults): string => {
  if (value === '' || value === 'default') return say(lang, 'optDefault', defaultText(lang, key, defaults))
  if (key.startsWith('way.')) return say(lang, value === 'on' ? 'on' : 'off')
  const part = lastPart(key)
  if (part === 'model') return modelName(value)
  if (part === 'tools') return say(lang, value === 'read' ? 't_read' : value === 'run' ? 't_run' : 't_all')
  if (part === 'noRole') return say(lang, value === 'log' ? 'n_log' : 'n_refuse')

  return said(lang, value)
}

export const roleName = (
  lang: Lang,
  layers: Layers,
  id: string,
  scope: Scope = 'chat',
  pending: Pending = {},
): string =>
  said(lang, shown(layers, pending, `role.${id}.name`, scope).v) ||
  said(lang, saved(layers, `role.${id}.name`, scope).v) ||
  id

export const keyText = (lang: Lang, layers: Layers, pending: Pending, scope: Scope, key: string): string => {
  if (key === 'note') return say(lang, 'words')
  if (key === OTHERS) return say(lang, 'cOthers')
  const [head, id = '', field = ''] = key.split('.')
  if (head === 'way') return isWord(`way_${id}`) ? say(lang, `way_${id}` as Word) : id
  if (head === 'limit') return say(lang, `l_${id as Limit}`)
  const name = roleName(lang, layers, id, scope, pending)
  if (field === 'name') return say(lang, 'cName', name)
  if (field === 'desc') return say(lang, 'cDesc', name)

  return isWord(`f_${field}`) ? say(lang, 'cField', name, say(lang, `f_${field}` as Word)) : key
}

export const planText = (lang: Lang, layers: Layers): string => {
  const on = waysOn(layers)

  return on.length === 0
    ? say(lang, 'srcDefault')
    : on.map(way => say(lang, `way_${way}`)).join(say(lang, 'sep'))
}

/** What the chat reads. `typeOf` answers the name a role is started by. */
export const wordsFor = (
  lang: Lang,
  layers: Layers,
  typeOf: (id: string) => string,
  scope: Scope = 'chat',
  pending: Pending = {},
): string => {
  const isZh = lang === 'zh'
  const has = new Set(roleIds(layers, scope, pending))
  const value = (key: string) => {
    const { v } = shown(layers, pending, key, scope)

    return v === 'default' ? '' : v
  }
  const on = waysOn(layers, scope, pending)
  const lines: string[] = []

  if (on.includes('review') && has.has('reviewer'))
    lines.push(
      isZh
        ? `改了文件后，先让“${typeOf('reviewer')}”看过，再说完成。`
        : `After changing files, have "${typeOf('reviewer')}" check them before you say the work is done.`,
    )
  if (on.includes('search') && has.has('finder')) {
    const most = value('limit.atOnce')
    lines.push(
      isZh
        ? `要读很多文件时，${most === '1' ? '启动一个' : `同时启动${most ? `最多 ${most} 个` : '几个'}`}“${typeOf('finder')}”，只把结论带回来。`
        : `When many files must be read, start ${most === '1' ? `one "${typeOf('finder')}"` : `${most ? `up to ${most}` : 'several'} "${typeOf('finder')}" at once`} and bring back only findings.`,
    )
  }
  if (on.includes('debate') && has.has('thinker-a') && has.has('thinker-b'))
    lines.push(
      isZh
        ? `遇到设计上的决定，让“${typeOf('thinker-a')}”和“${typeOf('thinker-b')}”讨论两轮：把一方的回答转给另一方，再给出一个答案。`
        : `For a design decision, have "${typeOf('thinker-a')}" and "${typeOf('thinker-b')}" discuss for two rounds: pass one's answer to the other, then give one answer.`,
    )
  if (has.size > 0) {
    const list = [...has]
      .map(
        id =>
          `${typeOf(id)}${isZh ? '（' : ' ('}${roleName(lang, layers, id, scope, pending)}${isZh ? '）' : ')'}`,
      )
      .join(say(lang, 'sep'))
    lines.push(
      isZh
        ? `启动子代理时，任务合适就选这些角色：${list}。不用指定模型，策略已经定好了。`
        : `When you start sub-agents, use these roles where they fit: ${list}. Name no model; the strategy sets it.`,
    )
  }
  const own = value('note')
  if (own) lines.push(own)

  return lines.join('\n')
}

/** `/strategy`: what is in force for this chat, with where each value comes from. */
export const listing = (lang: Lang, layers: Layers, defaults: Defaults, words: string): string => {
  if (isEmpty(layers)) return say(lang, 'noPlan')
  const keys = [...new Set([...Object.keys(layers.project), ...Object.keys(layers.chat)])]
  const lines = keys
    .filter(key => !/^role\..+\.(name|desc)$/.test(key) && key !== 'note')
    .filter(key => !/^role\.[^_]/.test(key) || inForce(layers, `role.${key.split('.')[1]}.name`) !== '')
    .map(key => {
      const { v, src } = saved(layers, key, 'chat')

      return `- ${keyText(lang, layers, {}, 'chat', key)}: ${valueText(lang, key, v, defaults)} (${say(lang, srcWord(src))})`
    })

  return [...lines, '', `${say(lang, 'words')}:`, words || say(lang, 'wordsNone')].join('\n')
}
