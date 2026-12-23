// Everything read from or kept outside this chat: the strategies and the short
// record each chat leaves for the others, in the plugin's own store, and Claude
// Code's list of live chats, which is only read.

import type { EngineInterface } from 'claude-code'

import type { ChatRecord, ChatRow, Me } from '../types'
import type { Layers, Pending } from './plan'
import { applyTo, cleanPlan } from './plan'

const DAY = 24 * 60 * 60 * 1000
const SHOW_RECORD = 7 * DAY
const KEEP = 60 * DAY
const TRIES = 8

export const projectKey = (project: string): string => `project:${project}`
export const chatKey = (chat: string): string => `chat:${chat}`
const clearingKey = (chat: string): string => `clearing:${chat}`
const recordKey = (chat: string): string => `record:${chat}`

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

const planOf = (stored: unknown) => cleanPlan(isObject(stored) ? stored.plan : undefined)

export async function readLayers($: EngineInterface, project: string, chat: string): Promise<Layers> {
  return {
    project: planOf(await $.store.get(projectKey(project))),
    chat: planOf(await $.store.get(chatKey(chat))),
  }
}

/**
 * Lays the changes over the layer as it stands now, so two chats that change
 * different values at the same time both keep theirs. Answers what stood there.
 */
export async function changeLayer($: EngineInterface, key: string, pending: Pending): Promise<Pending> {
  for (let n = 0; n < TRIES; n += 1) {
    const held = await $.store.get(key, { isVersioned: true })
    const { plan, before } = applyTo(planOf(held.value), pending)
    const at = await $.clock.now()
    const { isSet } = await $.store.set(key, { plan, at }, { ifVersion: held.version })
    if (isSet) return before
  }
  throw new Error('another chat kept changing the same strategy')
}

async function configDir($: EngineInterface): Promise<string> {
  const own = await $.env.get('CLAUDE_CONFIG_DIR')
  if (own) return own
  const home = (await $.env.get('HOME')) ?? (await $.env.get('USERPROFILE')) ?? ''

  return `${home}/.claude`
}

type Live = {
  sessionId: string
  host: string | null
  cwd: string
  name: string
  status: string
}

/** Claude Code keeps one small file per running chat. A file that does not read is passed over. */
async function liveChats($: EngineInterface): Promise<Live[]> {
  const dir = `${await configDir($)}/sessions`
  if (!(await $.fs.exists(dir))) return []
  const files = (await $.fs.list(dir)).filter(entry => entry.name.endsWith('.json')).slice(0, 200)
  const found = await Promise.all(
    files.map(async (entry): Promise<Live | null> => {
      try {
        const data: unknown = JSON.parse(String(await $.fs.read(`${dir}/${entry.name}`)))
        if (!isObject(data) || !text(data.sessionId)) return null

        return {
          sessionId: text(data.sessionId),
          host: text(data.hostSessionId) || null,
          cwd: text(data.cwd),
          name: text(data.name),
          status: text(data.status),
        }
      } catch {
        return null
      }
    }),
  )

  return found.filter((one): one is Live => one !== null)
}

const baseName = (path: string): string => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path

/** A worktree counts as the project it was cut from. */
export async function projectAt($: EngineInterface, folder: string): Promise<string> {
  try {
    const copy = await $.vcs.detect({ path: folder })

    return copy === null ? folder : (copy.mainRoot ?? copy.root)
  } catch {
    return folder
  }
}

async function agentFiles($: EngineInterface, folder: string): Promise<string[]> {
  if (!(await $.fs.exists(folder))) return []
  const files = (await $.fs.list(folder)).filter(entry => entry.name.endsWith('.md')).slice(0, 100)
  const names = await Promise.all(
    files.map(async entry => {
      const fallback = entry.name.replace(/\.md$/, '')
      try {
        const head = String(await $.fs.read(`${folder}/${entry.name}`)).slice(0, 2000)

        return /^name:\s*["']?([\w-]+)/m.exec(head)?.[1] ?? fallback
      } catch {
        return fallback
      }
    }),
  )

  return names
}

export async function readSetup(
  $: EngineInterface,
  root: string,
): Promise<{ agents: string[]; workflows: number }> {
  const folder = `${root}/.claude/workflows`
  const workflows = (await $.fs.exists(folder)) ? (await $.fs.list(folder)).length : 0

  return { agents: await agentFiles($, `${root}/.claude/agents`), workflows }
}

export async function whoAmI($: EngineInterface): Promise<Me> {
  const sessionId = await $.session.id()
  // The desktop app's id outlives a clear, so the chat keeps its exceptions.
  const chat = (await $.env.get('CLAUDE_CODE_HOST_SESSION_ID')) || sessionId
  const root = await $.session.root()
  const project = await projectAt($, root)
  let title = ''
  let files: string[] = []
  try {
    title = (await liveChats($)).find(one => one.sessionId === sessionId)?.name ?? ''
    files = [
      ...(await agentFiles($, `${root}/.claude/agents`)),
      ...(await agentFiles($, `${await configDir($)}/agents`)),
    ]
  } catch {
    // The names are a help to the reader; the strategy works without them.
  }
  const tools = await $.tool.list()

  return {
    chat,
    sessionId,
    project,
    projectName: baseName(project),
    title,
    root,
    files: [...new Set(files)],
    canOpenBeside: tools.some(tool => tool.name === 'mcp__ccd_window__open_session_in'),
  }
}

const recordOf = (value: unknown): ChatRecord | null =>
  isObject(value) &&
  text(value.project) !== '' &&
  typeof value.at === 'number' &&
  isObject(value.lead) &&
  isObject(value.stats) &&
  Array.isArray(value.members) &&
  Array.isArray(value.log)
    ? (value as unknown as ChatRecord)
    : null

/** A `claude -p` run started inside a chat carries that chat's id; it leaves no record in its name. */
export async function writeRecord($: EngineInterface, chat: string, record: ChatRecord): Promise<void> {
  if ((await $.env.get('CLAUDE_CODE_ENTRYPOINT')) === 'sdk-cli') return
  await $.store.set(recordKey(chat), record)
}

/** The chats that run now, and those this plugin saw in the last week. */
export async function readChats($: EngineInterface, own: string): Promise<ChatRow[]> {
  const records = new Map<string, ChatRecord>()
  for (const key of await $.store.keys()) {
    if (!key.startsWith('record:')) continue
    const record = recordOf(await $.store.get(key))
    if (record !== null) records.set(key.slice('record:'.length), record)
  }
  const now = await $.clock.now()
  const projects = new Map<string, string>()
  const rows = new Map<string, ChatRow>()
  for (const live of await liveChats($)) {
    const key = live.host ?? live.sessionId
    const record = records.get(key) ?? null
    let project = record?.project ?? projects.get(live.cwd)
    if (project === undefined) {
      project = await projectAt($, live.cwd)
      projects.set(live.cwd, project)
    }
    rows.set(key, {
      key,
      host: live.host,
      title: live.name || record?.title || '',
      project,
      projectName: baseName(project),
      state: live.status === 'busy' || live.status === 'waiting' ? live.status : 'idle',
      record,
    })
  }
  for (const [key, record] of records) {
    if (rows.has(key) || now - record.at > SHOW_RECORD) continue
    rows.set(key, {
      key,
      host: key.startsWith('local_') ? key : null,
      title: record.title,
      project: record.project,
      projectName: record.projectName,
      state: 'stopped',
      record,
    })
  }

  return [...rows.values()].sort(
    (a, b) =>
      Number(b.key === own) - Number(a.key === own) ||
      Number(a.state === 'stopped') - Number(b.state === 'stopped') ||
      (b.record?.at ?? 0) - (a.record?.at ?? 0),
  )
}

/** Notes that this conversation was asked to record and clear itself. */
export async function markClearing($: EngineInterface, chat: string, sessionId: string): Promise<void> {
  await $.store.set(clearingKey(chat), { sessionId, at: await $.clock.now() })
}

/** True once, in the conversation that follows the one that was asked. */
export async function takeClearing($: EngineInterface, chat: string, sessionId: string): Promise<boolean> {
  const asked = await $.store.get(clearingKey(chat))
  if (!isObject(asked) || asked.sessionId === sessionId) return false
  await $.store.delete(clearingKey(chat))

  return typeof asked.at === 'number' && (await $.clock.now()) - asked.at < DAY
}

/** What long gone chats left. A chat still in use keeps its exceptions; project strategies stay. */
export async function prune($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  const seen = async (key: string): Promise<number> => {
    const value = await $.store.get(key)

    return isObject(value) && typeof value.at === 'number' ? value.at : 0
  }
  for (const key of await $.store.keys()) {
    const isChat = key.startsWith('chat:')
    if (!isChat && !key.startsWith('record:') && !key.startsWith('clearing:')) continue
    const { version } = await $.store.get(key, { isVersioned: true })
    const at = Math.max(await seen(key), isChat ? await seen(recordKey(key.slice('chat:'.length))) : 0)
    if (now - at > KEEP) await $.store.delete(key, { ifVersion: version })
  }
}
