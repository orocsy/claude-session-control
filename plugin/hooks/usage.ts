// The weekly plan usage, as pure rules: what a reading says, which week it
// belongs to, and when the next one is due. See docs/USAGE.md.

import type { History, Lease, Week } from '../types'

export const MINUTE = 60_000
export const HOUR = 60 * MINUTE
export const WEEK = 7 * 24 * HOUR

export type Window = { id: string; label: string; p: number; reset: number; isWeekly: boolean }
export type Reading = { kind: 'windows'; windows: Window[] } | { kind: 'none' } | { kind: 'failed' }

export const NO_HISTORY: History = { v: 1, names: {}, weeks: [] }
export const NO_LEASE: Lease = { by: '', until: 0, read: 0, failed: 0, why: '' }

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0)

const nameOf = (label: string): string => (label.split('·').at(-1) ?? '').trim().slice(0, 40)

/** `all`, or the model's name in lower case. */
export const idOf = (label: string): string => {
  const name = nameOf(label).toLowerCase()

  return /\ball\b|所有|全部/.test(name) ? 'all' : name
}

/** What the desktop app's usage tool answered. */
export const readAnswer = (text: string): Reading => {
  let plan: unknown
  try {
    const answer: unknown = JSON.parse(text)
    plan = isObject(answer) ? answer.plan : undefined
  } catch {
    return { kind: 'failed' }
  }
  if (!isObject(plan)) return { kind: 'failed' }
  if (plan.status === 'not_applicable') return { kind: 'none' }
  if (plan.status !== 'ok' || !Array.isArray(plan.windows)) return { kind: 'failed' }
  const windows = plan.windows.flatMap((one: unknown): Window[] => {
    if (!isObject(one) || typeof one.label !== 'string' || typeof one.percentUsed !== 'number') return []
    const reset = Date.parse(String(one.resetsAt))
    const id = idOf(one.label)
    if (id === '' || !Number.isFinite(reset) || !Number.isFinite(one.percentUsed) || one.percentUsed < 0)
      return []

    return [
      {
        id,
        label: nameOf(one.label),
        p: Math.round(one.percentUsed),
        reset,
        isWeekly: /week|周/i.test(one.label),
      },
    ]
  })

  return windows.length === 0 ? { kind: 'failed' } : { kind: 'windows', windows }
}

/** What the plugin can measure by itself: the weekly number for all models. */
export const readOwn = (
  limits: readonly { kind: string; percentUsed: number; resetsAt?: string }[],
): Window[] =>
  limits.flatMap(one => {
    const reset = Date.parse(one.resetsAt ?? '')
    if (one.kind !== 'seven_day' || !Number.isFinite(reset) || !Number.isFinite(one.percentUsed)) return []

    return [{ id: 'all', label: '', p: Math.round(one.percentUsed), reset, isWeekly: true }]
  })

const isCount = (value: unknown): boolean =>
  isObject(value) && typeof value.p === 'number' && num(value.at) > 0

const weekOf = (one: unknown): Week | null => {
  if (!isObject(one) || num(one.reset) === 0 || !isObject(one.w)) return null
  const w = Object.entries(one.w).filter(([, value]) => isCount(value))

  // Fields a later version added stay in it.
  return w.length === 0
    ? null
    : ({ ...one, from: num(one.from), w: Object.fromEntries(w) } as unknown as Week)
}

/** Whether this version may write over what is stored: nothing yet, or its own kind. */
export const isOurs = (raw: unknown): boolean =>
  raw === undefined || (isObject(raw) && raw.v === 1 && Array.isArray(raw.weeks))

/** The stored history, without whatever in it does not read. */
export const cleanHistory = (raw: unknown): History => {
  if (raw === undefined || !isOurs(raw) || !isObject(raw) || !Array.isArray(raw.weeks)) return NO_HISTORY
  const names = isObject(raw.names) ? raw.names : {}

  return {
    v: 1,
    names: Object.fromEntries(
      Object.entries(names).filter((one): one is [string, string] => typeof one[1] === 'string'),
    ),
    weeks: raw.weeks.map(weekOf).filter((one): one is Week => one !== null),
  }
}

/** What to store: the new history, with everything beside it that this version cannot read. */
export const toStore = (raw: unknown, next: History): object => {
  if (!isObject(raw) || !Array.isArray(raw.weeks)) return next
  const stored: unknown[] = raw.weeks
  const whole = next.weeks.map(week => {
    const old = stored.find(one => isObject(one) && one.reset === week.reset && weekOf(one) !== null)
    const odd =
      isObject(old) && isObject(old.w) ? Object.entries(old.w).filter(([, value]) => !isCount(value)) : []

    return odd.length === 0 ? week : { ...week, w: { ...Object.fromEntries(odd), ...week.w } }
  })

  return { ...raw, ...next, weeks: [...whole, ...stored.filter(one => weekOf(one) === null)] }
}

// A time ahead of now was written while the clock was wrong: it counts for nothing.
const past = (at: number, now: number): number => (at > now + MINUTE ? 0 : at)

export const cleanLease = (raw: unknown, now: number): Lease =>
  isObject(raw)
    ? {
        by: typeof raw.by === 'string' ? raw.by : '',
        until: num(raw.until) > now + 3 * MINUTE ? 0 : num(raw.until),
        read: past(num(raw.read), now),
        failed: past(num(raw.failed), now),
        why: raw.why === 'none' ? 'none' : '',
      }
    : NO_LEASE

const weekFor = (weeks: readonly Week[], reset: number): Week | undefined =>
  weeks
    .filter(one => Math.abs(one.reset - reset) <= HOUR)
    .sort((a, b) => Math.abs(a.reset - reset) - Math.abs(b.reset - reset))[0]

/**
 * Lays a reading taken at `at` over the history, at `now`. The same history
 * comes back when nothing in it counts.
 */
export const withReading = (history: History, windows: readonly Window[], at: number, now = at): History => {
  // Of two with one name, the one named weekly is meant, not the five hours.
  const isShort = (one: Window): boolean =>
    !one.isWeekly && windows.some(other => other.isWeekly && other.id === one.id)
  const taken = windows.filter(
    one =>
      one.reset - at >= MINUTE &&
      !isShort(one) &&
      (one.isWeekly ||
        one.reset - at > 6 * HOUR ||
        weekFor(history.weeks, one.reset)?.w[one.id] !== undefined),
  )
  const once = taken.filter(one => taken.filter(other => other.id === one.id).length === 1)
  if (once.length === 0) return history
  const names = { ...history.names }
  let weeks = [...history.weeks]
  let isChanged = false
  for (const { id, label, p, reset } of once) {
    if (label !== '') names[id] = label
    const old = weekFor(weeks, reset)
    if (old === undefined) {
      isChanged = true
      weeks = [...weeks, { reset, from: at, w: { [id]: { p, at } } }]
      continue
    }
    // A slower chat's save does not put an older number over a newer one.
    if (past(old.w[id]?.at ?? 0, now) > at) continue
    isChanged = true
    weeks = weeks.map(one => (one === old ? { ...one, w: { ...one.w, [id]: { p, at } } } : one))
  }

  return isChanged ? { v: 1, names, weeks } : history
}

/** Own numbers without those lower than the week already has: said again, they may be hours old. */
export const notLower = (history: History, windows: readonly Window[]): Window[] =>
  windows.filter(one => one.p >= (weekFor(history.weeks, one.reset)?.w[one.id]?.p ?? 0))

export const lastRead = (week: Week): number => Math.max(...Object.values(week.w).map(one => one.at))

/** When the week was read, as the page shows it: the time of the number for all models. */
export const readAt = (week: Week): number => week.w.all?.at ?? lastRead(week)

export const newest = (history: History): Week | undefined =>
  [...history.weeks].sort(
    (a, b) =>
      lastRead(b) - lastRead(a) ||
      Number(b.w.all !== undefined) - Number(a.w.all !== undefined) ||
      b.reset - a.reset,
  )[0]

export const split = (history: History, now: number): { current: Week | null; past: Week[] } => {
  const last = newest(history)
  const current = last !== undefined && last.reset > now ? last : null

  return {
    current,
    past: history.weeks.filter(one => one !== current).sort((a, b) => b.reset - a.reset),
  }
}

/** Two weeks overlap when each began before the other's reset. */
export const isOverlapped = (history: History, week: Week): boolean =>
  history.weeks.some(one => one !== week && one.from < week.reset && week.from < one.reset)

/** The model windows, the one read last first. */
export const models = (history: History): string[] => {
  const at = new Map<string, number>()
  for (const week of history.weeks)
    for (const [id, one] of Object.entries(week.w))
      if (id !== 'all') at.set(id, Math.max(at.get(id) ?? 0, one.at))

  return [...at].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id]) => id)
}

/** A model's number that is over an hour older than the week's own time. */
export const isOlder = (week: Week, id: string): boolean => {
  const one = week.w[id]

  return id !== 'all' && one !== undefined && week.w.all !== undefined && week.w.all.at - one.at > HOUR
}

/** In the last ten minutes of the week, with one to spare for the reading itself. */
const isLastCall = (reset: number, now: number): boolean => reset - now >= MINUTE && reset - now < 10 * MINUTE

/** Whether a try that saved nothing is too recent for the next. */
export const isWaiting = (history: History, lease: Lease, now: number): boolean => {
  if (lease.failed <= lease.read) return false
  const isEnding = isLastCall(newest(history)?.reset ?? 0, now)
  const wait = lease.why === 'none' ? HOUR : (isEnding ? 2 : 10) * MINUTE

  return now - lease.failed < wait
}

/** Whether Claude Code's own number should be saved: hourly, and once as the week ends. */
export const isOwnDue = (history: History, now: number): boolean => {
  const at = Math.max(0, ...history.weeks.map(one => past(one.w.all?.at ?? 0, now)))
  const reset = newest(history)?.reset ?? 0

  return now - at >= HOUR || (isLastCall(reset, now) && at < reset - 10 * MINUTE)
}

/** Whether an open chat should read now without being asked. */
export const isDue = (history: History, lease: Lease, now: number): boolean => {
  if (isWaiting(history, lease, now)) return false
  if (now - lease.read >= HOUR) return true
  const reset = newest(history)?.reset ?? 0
  // Once shortly before the week ends, and once soon after the next one began.
  if (isLastCall(reset, now)) return lease.read < reset - 10 * MINUTE

  return now - reset >= 2 * MINUTE && lease.read < reset
}
