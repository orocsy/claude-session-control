// What the panel's buttons do, and what keeps this chat's own picture current.

import type { EngineInterface } from 'claude-code'

import type { Member, Sheet, Undo, View } from '../types'
import {
  carryOver,
  changeLayer,
  chatKey,
  markClearing,
  projectKey,
  readChats,
  readLayers,
  readSetup,
  takeClearing,
  whoAmI,
  writeRecord,
} from './data'
import type { Layers, Pending, Scope } from './plan'
import { changes, inForce, isEmpty, toTokens, undoing, withFirstLimits } from './plan'
import { syncRoles, typeOf } from './roles'
import {
  NO_STATS,
  getChats,
  getIsRoomAsked,
  getLang,
  getLayers,
  getLead,
  getLog,
  getMe,
  getMembers,
  getOthers,
  getStats,
  getTold,
  getView,
  setChats,
  setIsRoomAsked,
  setLang,
  setLayers,
  setLog,
  setMe,
  setMembers,
  setOthers,
  setPending,
  setReaders,
  setSetup,
  setStats,
  setSwaps,
  setTold,
  setUndo,
  setView,
} from './state'
import { PREFIX } from './guard'
import type { Lang, Word } from './words'
import { modelName, planText, roleName, say, wordsFor } from './words'

export const PANE = 'control'
const MOST_MEMBERS = 60
const MOST_ENTRIES = 40

/** A failure to keep a count or a note must never stop the chat's own work. */
export const quietly = async (work: () => Promise<unknown>): Promise<void> => {
  try {
    await work()
  } catch (error) {
    failures.push(String(error))
  }
}
/** Does what a button asked. A press that fails says so in the panel. */
export async function attempt($: EngineInterface, work: () => Promise<unknown>): Promise<void> {
  try {
    await work()
  } catch (error) {
    await setView($, { sheet: null, toast: say(await getLang($), 'tFailed', String(error)) })
  }
}

/** The last few, for `/strategy` to show: a count that stopped should not stop unseen. */
export const failures: string[] = []

export async function note($: EngineInterface, word: Word, ...args: string[]): Promise<void> {
  const at = await $.clock.now()
  await setLog($, list => [{ at, word, args }, ...list].slice(0, MOST_ENTRIES))
}

export const memberName = (lang: Lang, layers: Layers, member: Pick<Member, 'role' | 'type'>): string =>
  member.role === null ? member.type.replace(/^session-control:/, '') : roleName(lang, layers, member.role)

export const isLive = (status: string): boolean =>
  status === 'running' || status === 'waiting' || status === 'pending'

/** The strategy as it stands on disk; a drawing follows when it changed. */
export async function refreshLayers($: EngineInterface): Promise<Layers> {
  // A start that comes before this chat knows its project must not pass as "no strategy".
  if ((await getMe($)) === null) await identify($)
  const me = await getMe($)
  if (me === null) throw new Error('this chat could not be identified')
  const fresh = await readLayers($, me.project, me.chat)
  const held = await getLayers($)
  if (JSON.stringify(fresh) !== JSON.stringify(held))
    await setLayers($, () => ({ project: { ...fresh.project }, chat: { ...fresh.chat } }))

  return fresh
}

export async function wordsNow($: EngineInterface): Promise<string> {
  const me = await getMe($)

  return wordsFor(await getLang($), await getLayers($), typeOf(me?.files ?? []))
}

// Claude Code offers a newly registered role from the next turn on.
const LATER = '\n\nIf one of these roles cannot be started yet, it can be from your next turn on.'

/** Gives the chat the strategy's words when they are not the ones it was given last. */
export async function tell($: EngineInterface): Promise<void> {
  const words = await wordsNow($)
  let before = ''
  // Claimed in one step, so two events at the same moment do not say it twice.
  await setTold($, now => {
    before = now

    return words
  })
  if (words === before) return
  const text =
    words === ''
      ? isEmpty(await getLayers($))
        ? 'The team strategy for this chat was switched off. Build your team your own way again.'
        : 'The person took back the instructions of the team strategy for this chat. Its limits still hold.'
      : `The person set this team strategy for this chat in the session control panel${before === '' ? '' : ' (it replaces the one before)'}. It applies until it changes:\n\n${words}${words.includes(PREFIX) ? LATER : ''}`
  try {
    const answer = await $.session.append({ message: { type: 'user', content: [{ type: 'text', text }] } })
    if ('deny' in answer && answer.deny !== undefined) await setTold($, () => before)
  } catch (error) {
    await setTold($, () => before)
    throw error
  }
}

/** Brings the member list in line with Claude Code's own, which forgets the finished ones. */
export async function reconcile($: EngineInterface): Promise<void> {
  const known = new Map((await $.agent.list()).map(one => [one.id, one]))
  await setMembers($, list =>
    list.map(member => {
      const one = known.get(member.id)
      if (one === undefined)
        return member.status === 'running' ? { ...member, status: 'done' as const } : member
      const status = isLive(one.status)
        ? ('running' as const)
        : one.status === 'killed'
          ? ('stopped' as const)
          : one.status === 'failed'
            ? ('failed' as const)
            : ('done' as const)

      return { ...member, status, tokens: one.tokenCount || member.tokens }
    }),
  )
}

export function keepMember($: EngineInterface, member: Member): Promise<Member[]> {
  return setMembers($, list => [member, ...list.filter(one => one.id !== member.id)].slice(0, MOST_MEMBERS))
}

export async function leaveRecord($: EngineInterface): Promise<void> {
  const me = await getMe($)
  if (me === null) return
  await writeRecord($, me.chat, {
    project: me.project,
    projectName: me.projectName,
    title: me.title,
    sessionId: me.sessionId,
    at: await $.clock.now(),
    lead: await getLead($),
    members: (await getMembers($)).slice(0, 12).map(({ label: _own, ...rest }) => rest),
    stats: await getStats($),
    log: (await getLog($)).slice(0, 12),
  })
}

// How the last conversation ended, and the one an unbroken run of clears began with.
let end = { reason: '', origin: '' }

/** Notes how a conversation ended, for the next look at who this chat is. */
export const noteEnd = (sessionId: string, reason: string): void => {
  end = { reason, origin: reason === 'clear' ? end.origin || sessionId : '' }
}

/** Finds out who this chat is. After a clear it is a new conversation, and the counts start over. */
export async function identify($: EngineInterface): Promise<void> {
  const before = await getMe($)
  const now = await whoAmI($)
  if (before !== null && before.sessionId !== now.sessionId) {
    await setSwaps($, () => ({}))
    await setIsRoomAsked($, () => false)
    if (end.reason === 'clear' && now.chat === now.sessionId) await carryOver($, end.origin, now.chat)
    // Where another conversation was opened, Claude Code brought its own values back.
    if (end.reason !== 'resume') {
      await setTold($, () => '')
      await setMembers($, () => [])
      await setStats($, () => NO_STATS)
      await setReaders($, () => [])
    }
    end = { reason: '', origin: '' }
  }
  // Last, so a step that failed is done again at the next look.
  await setMe($, () => now)
}

/** After a clear the panel asked for, the new conversation is told where its progress is. */
export async function pickUp($: EngineInterface): Promise<void> {
  const me = await getMe($)
  if (me === null) return
  const asked = await takeClearing($, me.chat, me.sessionId)
  if (!asked) return
  await $.session.append({
    message: {
      type: 'user',
      content: [
        {
          type: 'text',
          text: 'This chat was cleared after it was asked to record its progress. If what comes next continues that work, read the handoff file first: the one your instructions name, or else `.claude/handoff.md` in the project if it is there.',
        },
      ],
    },
  })
}

// ---- the strategy -------------------------------------------------------

type Target = { project: string; chat: string; isHere: boolean }

/** The chat on show: this one, or the one picked in the large view. */
export async function target($: EngineInterface): Promise<Target> {
  const me = await getMe($)
  const { viewed } = await getView($)
  const row = viewed === null ? undefined : (await getChats($)).find(one => one.key === viewed)
  if (row !== undefined) return { project: row.project, chat: row.key, isHere: false }

  return { project: me?.project ?? '', chat: me?.chat ?? '', isHere: true }
}

export async function shownLayers($: EngineInterface): Promise<Layers> {
  return (await target($)).isHere ? getLayers($) : getOthers($)
}

/** One change on the strategy screen, kept aside until it is applied. */
export async function edit(
  $: EngineInterface,
  change: (layers: Layers, pending: Pending, scope: Scope) => Pending,
): Promise<void> {
  const layers = await shownLayers($)
  const { scope } = await getView($)
  await setPending($, now => ({ ...withFirstLimits(layers, now, change(layers, now, scope), scope) }))
}

async function afterChange($: EngineInterface): Promise<void> {
  const me = await getMe($)
  const layers = await refreshLayers($)
  await syncRoles($, await getLang($), layers, me?.files ?? [])
  // The chat reads the new words with its next request, so changes made one after
  // another reach it as one.
  const at = await target($)
  if (!at.isHere) {
    const fresh = await readLayers($, at.project, at.chat)
    // Another chat may have been opened while this one was read.
    if ((await target($)).chat !== at.chat) return
    await setOthers($, () => ({ project: { ...fresh.project }, chat: { ...fresh.chat } }))
  }
}

export async function apply($: EngineInterface): Promise<void> {
  const lang = await getLang($)
  // Open changes keep the panel on their chat and scope. Once they are taken it can
  // move on, so where they go is settled before.
  const { scope } = await getView($)
  const at = await target($)
  const layers = await shownLayers($)
  const key = scope === 'project' ? projectKey(at.project) : chatKey(at.chat)
  let pending: Pending = {}
  // Taken in one step, so a second press finds nothing left to apply.
  await setPending($, now => {
    pending = now

    return {}
  })
  if (Object.keys(pending).length === 0) return
  const count = changes(layers, pending, scope).length
  try {
    const { before, after } = await changeLayer($, key, () => pending)
    await setUndo($, () => ({ scope, key, before: { ...before }, after: { ...after }, owner: at.chat }))
  } catch (error) {
    // Open again, but never on another chat or scope than the one they were made for.
    const isStill = (await target($)).chat === at.chat && (await getView($)).scope === scope
    if (isStill) await setPending($, now => ({ ...pending, ...now }))
    throw error
  }
  await setView($, { sheet: null, editing: null, toast: say(lang, 'tApplied') })
  await note($, 'ePlan', String(count), say(lang, scope === 'project' ? 'scopeProject' : 'scopeChat'))
  await afterChange($)
}

export async function takeBack($: EngineInterface): Promise<void> {
  let last: Undo | null = null
  await setUndo($, now => {
    last = now

    return null
  })
  try {
    await putBack($, last)
  } catch (error) {
    await setUndo($, now => now ?? last)
    throw error
  }
}

async function putBack($: EngineInterface, last: Undo | null): Promise<void> {
  if (last === null) return
  let left = 0
  await changeLayer($, last.key, plan => {
    const pending = undoing(plan, last.before, last.after)
    left = Object.keys(last.before).length - Object.keys(pending).length

    return pending
  })
  await setView($, { toast: say(await getLang($), left === 0 ? 'tUndone' : 'tUndonePart') })
  await note($, 'eUndo')
  await afterChange($)
}

// ---- members ------------------------------------------------------------

async function findMember($: EngineInterface, id: string): Promise<{ member: Member; name: string } | null> {
  const member = (await getMembers($)).find(one => one.id === id)
  if (member === undefined) return null

  return { member, name: memberName(await getLang($), await getLayers($), member) }
}

async function finish($: EngineInterface, word: Word, ...args: string[]): Promise<void> {
  await setView($, { sheet: null, toast: say(await getLang($), word, ...args) })
}

async function isThere($: EngineInterface, id: string): Promise<boolean> {
  return (await $.agent.list()).some(one => one.id === id && isLive(one.status))
}

export async function stopMember($: EngineInterface, id: string): Promise<void> {
  const found = await findMember($, id)
  if (found === null) return
  if (!(await isThere($, id))) {
    // It ended by itself, or a first press already stopped it.
    await reconcile($)
    await finish($, 'tEnded', found.name)

    return
  }
  const what = found.member.label ? `${found.name} ("${found.member.label}")` : found.name
  // Said ahead of the stop: the notice of it can start the chat's next turn at once.
  await $.session.append({
    message: {
      type: 'user',
      content: [
        {
          type: 'text',
          text: `The person pressed Stop on the sub-agent ${what} in the session control panel. The notice that it was stopped comes from that, not from you. Do not start it again unless they ask.`,
        },
      ],
    },
  })
  const ran = await $.tool.call({ tool: 'TaskStop', task_id: id })
  if (ran.deny !== undefined || ran.isError === true) {
    if (!(await isThere($, id))) {
      await reconcile($)
      await finish($, 'tEnded', found.name)

      return
    }
    await $.session.append({
      message: {
        type: 'user',
        content: [
          { type: 'text', text: `That stop did not go through; the sub-agent ${what} may still be running.` },
        ],
      },
    })
    await finish($, 'tFailed', ran.deny ?? ran.text ?? '')

    return
  }
  await note($, 'eStop', found.name)
  await finish($, 'tStopped', found.name)
  await reconcile($)
}

/** Answers whether it was sent. When not, the sheet stays open with what was typed. */
export async function messageMember($: EngineInterface, id: string, text: string): Promise<boolean> {
  const found = await findMember($, id)
  if (found === null) return false
  if (text.trim() === '') {
    await setView($, { toast: say(await getLang($), 'tEmpty') })

    return false
  }
  const sent = await $.session.send({ to: { agentId: id }, text: text.trim() })
  if (!sent.isDelivered) {
    await setView($, { toast: say(await getLang($), 'tFailed', sent.reason) })

    return false
  }
  await note($, 'eMessage', found.name)
  await finish($, 'tSent', found.name)

  return true
}

export async function moveMember($: EngineInterface, id: string, model: string): Promise<void> {
  const found = await findMember($, id)
  if (found === null) return
  await setSwaps($, swaps => ({ ...swaps, [id]: model }))
  await setMembers($, list => list.map(one => (one.id === id ? { ...one, model } : one)))
  await note($, 'eModel', found.name, modelName(model))
  await finish($, 'tModel', found.name, modelName(model))
}

// ---- the main chat ------------------------------------------------------

export async function compactChat($: EngineInterface): Promise<void> {
  // Resolves only once the chat is idle, so the press does not wait for it.
  void $.command.run({ command: 'compact' }).catch(async (error: unknown) => {
    await setView($, { toast: say(await getLang($), 'tFailed', String(error)) })
  })
  await note($, 'eCompact')
  await finish($, 'tCompact')
}

const HANDOFF =
  'Write your progress to a handoff file: the one your instructions name, or else `.claude/handoff.md` in the project. Say what the goal is, what is done, what was decided and why, and what is open. Read it back. Wait for sub-agents that are still running. Then clear this chat with a tool that can do it, or, if you have none, ask the person to type /clear.'

async function expectClear($: EngineInterface): Promise<void> {
  const me = await getMe($)
  if (me !== null) await markClearing($, me.chat, me.sessionId)
}

export async function clearChat($: EngineInterface): Promise<void> {
  await expectClear($)
  void $.prompt
    .submit({ text: `The person pressed "Record, then clear" in the session control panel. ${HANDOFF}` })
    .catch(async (error: unknown) => {
      await setView($, { toast: say(await getLang($), 'tFailed', String(error)) })
    })
  await note($, 'eClear')
  await finish($, 'tClear')
}

export async function remindChat($: EngineInterface): Promise<void> {
  const me = await getMe($)
  const reviewer = typeOf(me?.files ?? [])('reviewer')
  void $.prompt
    .submit({
      text: `The person pressed "Remind" in the session control panel: the last change to files is not reviewed yet. Have "${reviewer}" check it before you go on.`,
      wait: false,
    })
    .catch(async (error: unknown) => {
      await setView($, { toast: say(await getLang($), 'tFailed', String(error)) })
    })
  await note($, 'eRemind')
  await finish($, 'tRemind')
}

/** Asks once each time the context passes the limit, and again only after it has come down. */
export async function watchRoom($: EngineInterface, tokens: number): Promise<void> {
  const size = inForce(await getLayers($), 'limit.room')
  const isAsked = await getIsRoomAsked($)
  const most = toTokens(size)
  if (most === 0 || tokens < most * 0.8) {
    if (isAsked) await setIsRoomAsked($, () => false)

    return
  }
  if (isAsked || tokens < most) return
  await setIsRoomAsked($, () => true)
  await expectClear($)
  await $.session.append({
    message: {
      type: 'user',
      content: [
        {
          type: 'text',
          text: `This chat's context is at ${Math.round(tokens / 1000)}k tokens, past the ${size} the person set in the session control panel. At the next good stopping point: ${HANDOFF}`,
        },
      ],
    },
  })
  await note($, 'eRoom', size)
}

export async function fillBox($: EngineInterface, command: string): Promise<void> {
  // Where the box cannot be read it looks empty, so the command is put in beside
  // whatever is there and never over it.
  const box = await $.prompt.read()
  const isBusy = box.text.trim() !== ''
  const isFilled = !isBusy && (await $.prompt.fill({ text: command, mode: 'insert' })).isFilled
  const word = isFilled ? 'tFilled' : isBusy ? 'tBoxBusy' : 'tBoxNone'
  await setView($, { toast: say(await getLang($), word, command) })
}

// ---- moving around ------------------------------------------------------

export async function openPane($: EngineInterface, isFull: boolean): Promise<boolean> {
  await quietly(() => reconcile($))
  await quietly(() => refreshLayers($))
  if (isFull) await refreshChats($)
  const title = say(await getLang($), 'title')
  const opened = await $.ui.open(isFull ? { id: PANE, title, placement: 'full' } : { id: PANE, title })

  return opened.isPlaced
}

/** Answers whether the chat on show was gone, so that the panel went back to this one. */
export async function refreshChats($: EngineInterface): Promise<boolean> {
  const me = await getMe($)
  await quietly(() => leaveRecord($))
  const rows = await readChats($, me?.chat ?? '')
  await setChats($, () => rows)
  const { viewed } = await getView($)
  if (viewed === null || rows.some(one => one.key === viewed)) return false
  await viewChat($, null)
  await setView($, { toast: say(await getLang($), 'tGone') })

  return true
}

export async function viewChat($: EngineInterface, key: string | null): Promise<void> {
  const me = await getMe($)
  const row = (await getChats($)).find(one => one.key === key)
  const isOther = row !== undefined && row.key !== me?.chat
  if (isOther) {
    const fresh = await readLayers($, row.project, row.key)
    await setOthers($, () => ({ project: { ...fresh.project }, chat: { ...fresh.chat } }))
  }
  await setPending($, () => ({}))
  await setView($, {
    viewed: isOther ? row.key : null,
    open: null,
    sheet: null,
    editing: null,
    scope: 'chat',
    toast: '',
  })
}

export async function openBeside($: EngineInterface, host: string): Promise<void> {
  const ran = await $.tool.call({
    tool: 'mcp__ccd_window__open_session_in',
    session_id: host,
    target: 'split',
  })
  const lang = await getLang($)
  const isDone = ran.deny === undefined && ran.isError !== true
  await setView($, { toast: isDone ? say(lang, 'opened') : say(lang, 'tFailed', ran.deny ?? ran.text ?? '') })
}

export function openSheet($: EngineInterface, sheet: Sheet | null): Promise<View> {
  return setView($, { sheet, toast: '' })
}

export async function showMore($: EngineInterface): Promise<void> {
  const { isMore } = await getView($)
  const me = await getMe($)
  if (!isMore && me !== null)
    await quietly(async () => {
      const found = await readSetup($, me.root)
      await setSetup($, () => found)
    })
  await setView($, { isMore: !isMore })
}

export async function switchLang($: EngineInterface): Promise<void> {
  const wasTold = (await getTold($)) === (await wordsNow($))
  const lang = await setLang($, now => (now === 'zh' ? 'en' : 'zh'))
  await $.store.set('lang', lang)
  // The same words in the other language are no news to the chat.
  if (wasTold) {
    const words = await wordsNow($)
    await setTold($, () => words)
  }
  const me = await getMe($)
  await syncRoles($, lang, await getLayers($), me?.files ?? [])
}

export async function bandText($: EngineInterface): Promise<{ team: string; plan: string } | null> {
  const lang = await getLang($)
  const layers = await getLayers($)
  const running = (await getMembers($)).filter(one => one.status === 'running').length
  if (running === 0 && isEmpty(layers)) return null

  return { team: say(lang, 'band', running), plan: say(lang, 'bandPlan', planText(lang, layers)) }
}
