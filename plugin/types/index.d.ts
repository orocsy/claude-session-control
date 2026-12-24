/** One sub-agent of this chat, kept after Claude Code drops it from its own list. */
export type Member = {
  id: string
  /** The type it was started as, `session-control:builder` or `Explore`. */
  type: string
  /** The role of the strategy it runs as; null when it has none. */
  role: string | null
  /** The few words the chat gave the task. Never leaves this chat. */
  label: string
  status: 'running' | 'done' | 'stopped' | 'failed'
  model: string
  effort: string
  tokens: number
  startedAt: number
  depth: number
}

export type Stats = {
  starts: number
  noRole: number
  changed: number
  refused: number
  workflows: number
  /** Turns that changed files, and how many of them a reviewer saw afterwards. */
  rounds: number
  reviewed: number
  /** Edits so far, and the count when the last review began. */
  edits: number
  isDirty: boolean
  isTurnCounted: boolean
}

export type Entry = { at: number; word: string; args: string[] }

export type Lead = { model: string; effort: string; tokens: number }

/** Who this chat is: the keys its strategy is stored under. */
export type Me = {
  chat: string
  sessionId: string
  project: string
  projectName: string
  title: string
  root: string
  /** Agent files that share a name with a role decide all of it but the model. */
  files: string[]
  canOpenBeside: boolean
}

/** What a chat leaves for the large view of others: names and numbers, no task text. */
export type ChatRecord = {
  project: string
  projectName: string
  title: string
  sessionId: string
  at: number
  lead: Lead
  members: Omit<Member, 'label'>[]
  stats: Stats
  log: Entry[]
}

export type ChatRow = {
  key: string
  /** The desktop app's own id for the chat, when it has one. */
  host: string | null
  title: string
  project: string
  projectName: string
  state: 'busy' | 'idle' | 'waiting' | 'stopped'
  record: ChatRecord | null
}

export type Sheet =
  | { kind: 'plan' | 'compact' | 'clear' | 'remind' | 'mainModel' | 'mainEffort' }
  | { kind: 'stop' | 'message' | 'model'; id: string }
  | { kind: 'forget'; reset: number }

export type View = {
  tab: 'now' | 'plan' | 'usage'
  scope: 'project' | 'chat'
  /** The other chat on show; null for this one. */
  viewed: string | null
  /** The member whose controls are open. */
  open: string | null
  sheet: Sheet | null
  isMore: boolean
  editing: string | null
  template: string
  /** How many roles were added: the fields for a new one start empty after each. */
  added: number
  toast: string
}

/** One week of plan usage: a number per window (`all`, `fable`), each with the time it was read. */
export type Week = { reset: number; from: number; w: Record<string, { p: number; at: number }> }

export type History = { v: 1; names: Record<string, string>; weeks: Week[] }

/** Who reads now and until when, when the last reading and the last failure were, and why. */
export type Lease = { by: string; until: number; read: number; failed: number; why: '' | 'none' }

export type Usage = {
  history: History
  lease: Lease
  /** Where this chat can read: the desktop app's tool, or only Claude Code's own number. */
  source: '' | 'app' | 'own'
  /** Moves while the page is on show, so its times stay right. */
  minute: number
}

export type Undo = {
  scope: 'project' | 'chat'
  key: string
  before: Record<string, string | null>
  after: Record<string, string | null>
  owner: string
}

export type Setup = { agents: string[]; workflows: number }

declare module 'claude-code' {
  interface PluginState {
    'session-control': {
      me: Shaped<Me | null>
      lang: 'zh' | 'en'
      layers: Shaped<{ project: Record<string, string>; chat: Record<string, string> }>
      others: Shaped<{ project: Record<string, string>; chat: Record<string, string> }>
      pending: Shaped<Record<string, string | null>>
      members: Shaped<Member[]>
      stats: Shaped<Stats>
      log: Shaped<Entry[]>
      lead: Shaped<Lead>
      swaps: Shaped<Record<string, string>>
      readers: string[]
      chats: Shaped<ChatRow[]>
      view: Shaped<View>
      undo: Shaped<Undo | null>
      usage: Shaped<Usage>
      setup: Shaped<Setup | null>
      told: string
      isRoomAsked: boolean
    }
  }
}
