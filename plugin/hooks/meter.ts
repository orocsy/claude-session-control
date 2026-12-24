// Reads the plan usage and keeps it. Every open chat looks; one of them reads.

import type { EngineInterface } from 'claude-code'

import type { History, Lease } from '../types'
import { isRun } from './data'
import { getMe, getUsage, getView, setUsage } from './state'
import type { Reading } from './usage'
import {
  MINUTE,
  cleanHistory,
  cleanLease,
  isDue,
  isOwnDue,
  isOurs,
  isWaiting,
  notLower,
  readAnswer,
  readOwn,
  toStore,
  withReading,
} from './usage'

const TOOL = 'mcp__ccd_session_mgmt__get_usage'
const WEEKS = 'usage:weeks'
const LEASE = 'usage:lease'
const TRIES = 8

/** Answers whether there was anything to save. */
async function changeHistory(
  $: EngineInterface,
  change: (history: History, now: number) => History,
): Promise<boolean> {
  for (let n = 0; n < TRIES; n += 1) {
    const held = await $.store.get(WEEKS, { isVersioned: true })
    // Better no new number than the old ones gone.
    if (!isOurs(held.value)) throw new Error('the stored usage history does not read, so it was left alone')
    const old = cleanHistory(held.value)
    const next = change(old, await $.clock.now())
    if (next === old) return false
    const { isSet } = await $.store.set(WEEKS, toStore(held.value, next), { ifVersion: held.version })
    if (isSet) return true
  }
  throw new Error('other chats kept changing the usage history')
}

/** Takes the turn to read, when it is free. Only one chat gets it. */
async function claim($: EngineInterface, by: string, isWanted: (lease: Lease) => boolean): Promise<boolean> {
  const held = await $.store.get(LEASE, { isVersioned: true })
  const now = await $.clock.now()
  const lease = cleanLease(held.value, now)
  if (lease.until > now || !isWanted(lease)) return false
  const { isSet } = await $.store.set(
    LEASE,
    { ...lease, by, until: now + 2 * MINUTE },
    { ifVersion: held.version },
  )

  return isSet
}

async function settleLease($: EngineInterface, by: string, change: Partial<Lease>): Promise<void> {
  const held = await $.store.get(LEASE, { isVersioned: true })
  const lease = cleanLease(held.value, await $.clock.now())
  // The claim ran out and another chat took over: its word counts.
  if (lease.by !== by) return
  await $.store.set(LEASE, { ...lease, until: 0, ...change }, { ifVersion: held.version })
}

/** Brings what the page draws from in line with the store. */
export async function refreshUsage($: EngineInterface): Promise<{ history: History; lease: Lease }> {
  const history = cleanHistory(await $.store.get(WEEKS))
  const now = await $.clock.now()
  const lease = cleanLease(await $.store.get(LEASE), now)
  const held = await getUsage($)
  const isShown = (await getView($)).tab === 'usage'
  const minute = isShown ? Math.floor(now / MINUTE) : held.minute
  const fresh = { ...held, history, lease, minute }
  if (JSON.stringify(fresh) !== JSON.stringify(held)) await setUsage($, () => fresh)

  return { history, lease }
}

/** Whether the desktop app's tool is here and the person's own rules let it be used. */
async function hasTool($: EngineInterface): Promise<boolean> {
  if (!(await $.tool.list()).some(one => one.name === TOOL)) return false

  return (await $.tool.check({ tool: TOOL, input: {} })).decision !== 'deny'
}

/** Null when it takes over a minute: an answer that never comes must not end all reading here. */
async function inTime<T>($: EngineInterface, work: Promise<T>): Promise<T | null> {
  // A timer, not a sleep: a sleep would count against the time a press may take.
  return new Promise((done, fail) => {
    const timer = $.clock.after(MINUTE, () => done(null))
    work.then(done, fail).finally(() => timer.cancel())
  })
}

async function askTool($: EngineInterface): Promise<Reading> {
  try {
    const ran = await inTime($, $.tool.call({ tool: TOOL }))
    if (ran === null) return { kind: 'failed' }

    return ran.deny !== undefined || ran.isError === true ? { kind: 'failed' } : readAnswer(ran.text ?? '')
  } catch {
    return { kind: 'failed' }
  }
}

// A chat without the tool looks for it again after a while, not every time.
let noToolUntil = 0
let isReading = false

export type Outcome = 'read' | 'fresh' | 'busy' | 'failed' | 'noTool'

/**
 * One reading. `age` is how old the last one must be; without it, the rules for
 * an open chat decide. A press on Refresh also skips the wait after a failure.
 */
export async function readUsage(
  $: EngineInterface,
  age: number | null = null,
  isPressed = false,
): Promise<Outcome> {
  if (isReading) return 'busy'
  if (await isRun($)) return 'noTool'
  isReading = true
  try {
    const now = await $.clock.now()
    const { history, lease } = await refreshUsage($)
    const isWanted = (one: Lease): boolean => {
      if (age === null) return isDue(history, one, now)

      return now - one.read >= age && (isPressed || !isWaiting(history, one, now))
    }
    if (!isWanted(lease)) return 'fresh'
    if (age === null && now < noToolUntil) return 'noTool'
    if ((await inTime($, hasTool($))) !== true) {
      noToolUntil = now + MINUTE
      await setUsage($, one => (one.source === 'own' ? one : { ...one, source: 'own' }))

      return 'noTool'
    }
    noToolUntil = 0
    await setUsage($, one => (one.source === 'app' ? one : { ...one, source: 'app' }))
    const by = `${(await getMe($))?.chat ?? ''}:${now}:${Math.random()}`
    if (!(await claim($, by, isWanted))) return 'busy'
    const reading = await askTool($)
    const at = await $.clock.now()
    let isSaved = false
    try {
      isSaved =
        reading.kind === 'windows' &&
        (await changeHistory($, (one, late) => withReading(one, reading.windows, at, late)))
    } catch (error) {
      await settleLease($, by, { failed: at, why: '' })
      throw error
    }
    await settleLease(
      $,
      by,
      isSaved ? { read: at, failed: 0, why: '' } : { failed: at, why: reading.kind === 'none' ? 'none' : '' },
    )

    return isSaved ? 'read' : 'failed'
  } finally {
    isReading = false
    await refreshUsage($)
  }
}

/** The weekly number Claude Code itself reports, for where the app's tool is not there. */
export async function keepOwn(
  $: EngineInterface,
  limits: readonly { kind: string; percentUsed: number; resetsAt?: string }[],
  isNew: boolean,
): Promise<void> {
  const windows = readOwn(limits)
  if (windows.length === 0) return
  const now = await $.clock.now()
  if (!isOwnDue((await getUsage($)).history, now) || (await isRun($))) return
  await changeHistory($, one =>
    isOwnDue(one, now) ? withReading(one, isNew ? windows : notLower(one, windows), now) : one,
  )
  await refreshUsage($)
}

/** Takes one past week out for good. */
export async function forgetWeek($: EngineInterface, reset: number): Promise<void> {
  await changeHistory($, one => ({ ...one, weeks: one.weeks.filter(week => week.reset !== reset) }))
  await refreshUsage($)
}
