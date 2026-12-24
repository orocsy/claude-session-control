// The engine beneath the plugin, from memory: one chat in one project, a second
// chat of the same project, and a team the test controls.

import type { On } from 'claude-code'
import { mock } from 'claude-code/testing'

type AgentStatus = 'running' | 'completed' | 'killed' | 'failed'
export type Agent = {
  id: string
  type: string
  status: AgentStatus
  model: string
  tokenCount: number
  parentId?: string
}

export const PROJECT = 'project:/work/shop'
export const CHAT = 'chat:local_here'

const LIVE: Record<string, unknown> = {
  '1.json': {
    sessionId: 's-here',
    hostSessionId: 'local_here',
    cwd: '/work/shop',
    name: 'Fix checkout',
    status: 'busy',
  },
  '2.json': {
    sessionId: 's-two',
    hostSessionId: 'local_two',
    cwd: '/work/shop-tree',
    name: 'Redo page',
    status: 'idle',
  },
  '3.json': 'not json at all',
}

export const world = (
  on: On,
  options: {
    store?: Record<string, unknown>
    files?: Record<string, string>
    env?: Record<string, string>
    isStoreBroken?: boolean
  } = {},
) => {
  const files: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(LIVE).map(([name, data]) => [
        `/home/p/.claude/sessions/${name}`,
        typeof data === 'string' ? data : JSON.stringify(data),
      ]),
    ),
    ...options.files,
  }
  const agents: Agent[] = []
  const calls: { what: string; [key: string]: unknown }[] = []
  const state = {
    nextId: 1,
    sessionId: 's-here',
    box: '',
    stopDeny: undefined as string | undefined,
    sendFailure: undefined as string | undefined,
    spawnDeny: undefined as string | undefined,
    isStoreFull: false,
    /** How many of the next looks at the agent list never come back. */
    lostLists: 0,
    /** What the app's usage tool answers; without it the tool is not there. */
    usage: undefined as string | undefined,
    isUsageDenied: false,
    isUsageLost: false,
    /** Runs once, right before the next save: another chat is quicker. */
    onSave: undefined as (() => void) | undefined,
    /** While set, looks at the agent list wait for it; `waiting` counts them. */
    listGate: undefined as Promise<void> | undefined,
    waiting: 0,
    /** The box cannot be read, as where an app draws it itself. */
    isBoxHidden: false,
    /** Runs once: what happens in a member before its start has answered. */
    onSpawn: undefined as ((id: string) => Promise<unknown>) | undefined,
    /** A member is not on the list before its start has answered. */
    isListedLate: false,
    resolved: 'claude-opus-5-6',
  }

  const clock = mock.clock(on, { now: NOW })
  // A store the test can look into; a version goes up with every write.
  const stored = new Map<string, unknown>(Object.entries(options.store ?? {}))
  const versions = new Map<string, number>([...stored.keys()].map(key => [key, 1]))
  on('store.get', (_, e) => {
    if (options.isStoreBroken === true) throw new Error('disk')

    return e.isVersioned === true
      ? { value: stored.get(e.key), version: versions.get(e.key) ?? 0 }
      : { value: stored.get(e.key) }
  })
  on('store.set', (_, e) => {
    if (state.isStoreFull) throw new Error('disk full')
    const quicker = state.onSave
    state.onSave = undefined
    quicker?.()
    const version = versions.get(e.key) ?? 0
    if (e.ifVersion !== undefined && e.ifVersion !== version) return { value: { isSet: false, version } }
    stored.set(e.key, JSON.parse(JSON.stringify(e.value)))
    versions.set(e.key, version + 1)

    return { value: e.ifVersion === undefined ? undefined : { isSet: true, version: version + 1 } }
  })
  on('store.delete', (_, e) => {
    stored.delete(e.key)
    versions.delete(e.key)

    return { value: e.ifVersion === undefined ? undefined : { isDeleted: true, version: 0 } }
  })
  on('store.keys', () => ({ value: [...stored.keys()] }))
  mock.env(on, {
    HOME: '/home/p',
    LANG: 'en_US.UTF-8',
    CLAUDE_CODE_HOST_SESSION_ID: 'local_here',
    ...options.env,
  })
  const session = mock.session(on)

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: state.sessionId }))
  on('session.root', () => ({ value: '/work/shop' }))
  on('vcs.detect', (_, e) => ({
    vcs: 'git',
    root: e.path,
    mainRoot: e.path.startsWith('/work/shop') ? '/work/shop' : e.path,
    revision: null,
    branch: null,
    defaultBranch: null,
    remote: null,
  }))
  on('settings.read', () => ({ value: {} }))
  on('fs.exists', (_, e) => ({
    value: e.path in files || Object.keys(files).some(path => path.startsWith(`${e.path}/`)),
  }))
  on('fs.list', (_, e) => ({
    value: Object.keys(files)
      .filter(path => path.startsWith(`${e.path}/`))
      .map(path => ({
        name: path.slice(String(e.path).length + 1),
        kind: 'file' as const,
        size: 1,
        mtimeMs: 0,
        isLink: false,
      })),
  }))
  on('fs.read', (_, e) => ({ value: files[e.path] ?? '' }))
  on('tool.list', () => ({
    value: [
      { name: 'mcp__ccd_window__open_session_in', description: '', mcp: true },
      ...(state.usage === undefined
        ? []
        : [{ name: 'mcp__ccd_session_mgmt__get_usage', description: '', mcp: true }]),
    ],
  }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('command.run', (_, e) => {
    calls.push({ what: 'command', command: e.command })

    return { text: '' }
  })
  on('agent.limits', () => ({ value: { concurrent: 64, depth: 3, isBackgroundEnabled: true } }))
  on('agent.list', async () => {
    if (state.lostLists > 0) {
      state.lostLists -= 1
      await new Promise(() => {})
    }
    if (state.listGate !== undefined) {
      state.waiting += 1
      await state.listGate
    }

    return {
      value: agents.map(one => ({
        description: '',
        kind: 'local_agent' as const,
        taskStatus: one.status,
        label: '',
        startTime: 0,
        cwd: '/work/shop',
        tokenSamples: [],
        hasRow: true,
        ...one,
      })),
    }
  })
  on('agent.register', (_, e) => {
    calls.push({ what: 'register', ...e })

    return { value: { agent: `session-control:${e.name}` } }
  })
  on('agent.spawn', async (_, e) => {
    const id = e.resume?.agentId ?? `a${state.nextId}`
    if (e.resume === undefined) state.nextId += 1
    const model = e.model === undefined ? e.parentModel : `claude-${e.model}-5-5`
    if (state.spawnDeny !== undefined) return { deny: state.spawnDeny }
    const old = agents.find(one => one.id === id)
    const list = (): void => {
      if (old !== undefined) old.status = 'running'
      else
        agents.push({
          id,
          type: e.subagentType,
          status: 'running',
          model,
          tokenCount: 0,
          ...(e.parentAgentId === undefined ? {} : { parentId: e.parentAgentId }),
        })
    }
    const isLate = state.isListedLate
    if (!isLate) list()
    calls.push({ what: 'spawn', type: e.subagentType, model: e.model })
    const inside = state.onSpawn
    state.onSpawn = undefined
    await inside?.(id)
    if (isLate) list()

    return { model, agentId: id }
  })
  on('agent.report', (_, e) => ({ text: e.text }))
  on('tool.call', async (_, e) => {
    if (String(e.tool).endsWith('get_usage')) {
      calls.push({ what: 'usage' })
      if (state.isUsageLost) await new Promise(() => {})

      return { result: state.usage ?? '', text: state.usage ?? '' }
    }
    calls.push({ what: 'tool', tool: String(e.tool), input: { ...e } })
    if (String(e.tool) === 'TaskStop') {
      if (state.stopDeny !== undefined) return { deny: state.stopDeny }
      const one = agents.find(agent => agent.id === (e as { task_id?: string }).task_id)
      if (one !== undefined) one.status = 'killed'
    }

    return { result: {} }
  })
  on('tool.check', (_, e) => ({
    decision: state.isUsageDenied && e.tool.endsWith('get_usage') ? 'deny' : 'allow',
  }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('session.send', (_, e) => {
    if (state.sendFailure !== undefined) return { isDelivered: false, reason: state.sendFailure }
    calls.push({ what: 'send', to: e.to, text: e.text })

    return { isDelivered: true }
  })
  on('prompt.submit', (_, e) => {
    calls.push({ what: 'prompt', text: e.text })

    return { text: e.text }
  })
  on('prompt.read', () => ({ value: { text: state.isBoxHidden ? '' : state.box, cursor: 0 } }))
  on('prompt.fill', (_, e) => {
    state.box = e.mode === 'replace' ? e.text : state.box + e.text

    return { isFilled: true, text: state.box, cursor: state.box.length }
  })
  on('ui.open', (_, e) => {
    calls.push({ what: 'open', placement: e.placement })

    return { value: { isPlaced: true } }
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('session.compact', () => ({ messages: [{ role: 'user' as const, text: 'summary', toolUses: [] }] }))

  /** A save by another chat. */
  const put = (key: string, value: unknown): void => {
    stored.set(key, value)
    versions.set(key, (versions.get(key) ?? 0) + 1)
  }
  const told = () =>
    session
      .appended()
      .filter(row => row.door === 'note' && row.message.type === 'user')
      .map(row => row.message.content.map(block => ('text' in block ? String(block.text) : '')).join(''))

  return {
    agents,
    files,
    calls,
    clock,
    state,
    stored,
    put,
    told,
    of: (what: string) => calls.filter(call => call.what === what),
  }
}

export const PANE = (placement: 'dock' | 'full' = 'dock') =>
  ({
    plugin: 'session-control',
    component: 'Pane',
    requestId: 'control',
    props: {
      title: 'Session control',
      isFocused: false,
      bodyColumns: placement === 'full' ? 140 : 60,
      placement,
      scroll: { offset: 0, bodyRows: 40 },
      view: {},
    },
  }) as const

/** The mocked clock's start, so nothing stored at it counts as old. */
export const NOW = 1_800_000_000_000

export const TEAM = {
  plan: {
    'way.review': 'on',
    'role.builder.name': '@r_builder',
    'role.builder.desc': '@rd_builder',
    'role.builder.model': 'sonnet',
    'role.reviewer.name': '@r_reviewer',
    'role.reviewer.desc': '@rd_reviewer',
    'role.reviewer.model': 'opus',
    'role.reviewer.tools': 'run',
    'role.finder.name': '@r_finder',
    'role.finder.model': 'haiku',
    'role.finder.tools': 'read',
    'role.finder.window': '150k',
    'limit.atOnce': '2',
    'limit.depth': '1',
  },
  at: NOW,
}
