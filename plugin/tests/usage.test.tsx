import type { Engine } from 'claude-code/testing'
import { describe, expect, test } from 'claude-code/testing'

import type { History } from '../types'
import type { Window } from '../hooks/usage'
import {
  HOUR,
  MINUTE,
  NO_HISTORY,
  NO_LEASE,
  WEEK,
  cleanHistory,
  idOf,
  isDue,
  isOverlapped,
  isWaiting,
  readAnswer,
  readOwn,
  split,
  withReading,
} from '../hooks/usage'
import { NOW, PANE, world } from './world'

const RESET = NOW + 2 * 24 * HOUR
const win = (id: string, p: number, reset = RESET, isWeekly = true): Window => ({
  id,
  label: id === 'all' ? 'all models' : 'Fable',
  p,
  reset,
  isWeekly,
})
const both = (all: number, fable: number, reset = RESET) => [
  win('all', all, reset),
  win('fable', fable, reset),
]
const answer = (all: number, fable: number, reset = RESET, more: object[] = []) =>
  JSON.stringify({
    plan: {
      status: 'ok',
      windows: [
        { label: 'Weekly · all models', percentUsed: all, resetsAt: new Date(reset).toISOString() },
        { label: 'Weekly · Fable', percentUsed: fable, resetsAt: new Date(reset).toISOString() },
        ...more,
      ],
    },
    context: { status: 'ok' },
  })

describe('weeks', () => {
  test('a reading joins the week with its reset, and the last one wins', async () => {
    let now = withReading(NO_HISTORY, both(40, 20), NOW)
    now = withReading(now, both(38, 22, RESET + 59 * MINUTE), NOW + HOUR)
    expect(now.weeks).toEqual([
      { reset: RESET, from: NOW, w: { all: { p: 38, at: NOW + HOUR }, fable: { p: 22, at: NOW + HOUR } } },
    ])
    expect(withReading(now, both(1, 1, RESET + 2 * HOUR), NOW + HOUR).weeks).toHaveLength(2)
    // A slower chat does not put an older number back.
    expect(withReading(now, both(40, 20), NOW).weeks[0]?.w.all?.p).toBe(38)
  })

  test('around the reset the week that ends keeps its number', async () => {
    const now = withReading(NO_HISTORY, both(82, 64), NOW)
    expect(withReading(now, both(0, 0), RESET - 30_000)).toBe(now)
    expect(withReading(now, both(0, 0), RESET + 1)).toBe(now)
    const next = withReading(now, both(0, 0, RESET + WEEK), RESET + MINUTE)
    expect(split(next, RESET + MINUTE)).toMatchObject({
      current: { reset: RESET + WEEK, w: { all: { p: 0 } } },
      past: [{ reset: RESET, w: { all: { p: 82 }, fable: { p: 64 } } }],
    })
    expect(isOverlapped(next, next.weeks[0]!)).toBe(false)
  })

  test('a reset that moved, earlier or later, marks both weeks for good', async () => {
    for (const moved of [RESET + 24 * HOUR, RESET - 24 * HOUR]) {
      const now = withReading(withReading(NO_HISTORY, both(50, 1), NOW), both(2, 1, moved), NOW + HOUR)
      expect(now.weeks.map(one => isOverlapped(now, one))).toEqual([true, true])
    }
  })
})

describe('windows', () => {
  test('are known by their name in either language', async () => {
    expect(['Weekly · all models', '每周 · 所有模型', '每周 · 全部模型'].map(idOf)).toEqual([
      'all',
      'all',
      'all',
    ])
    expect(idOf('Weekly · Fable')).toBe('fable')
    expect(idOf('Weekly · Small')).toBe('small')
  })

  test('of five hours are never kept', async () => {
    const now = withReading(NO_HISTORY, both(50, 1), NOW)
    const five = (at: number, reset: number) => withReading(now, [win('5-hour', 9, reset, false)], at)
    expect(five(NOW, NOW + 5 * HOUR + MINUTE)).toBe(now)
    expect(five(RESET - 5 * HOUR, RESET)).toBe(now)
  })

  test('that say the same twice are not kept', async () => {
    expect(withReading(NO_HISTORY, [win('all', 1), win('all', 2)], NOW)).toBe(NO_HISTORY)
  })

  test('that do not read are passed over', async () => {
    expect(readAnswer('oops').kind).toBe('failed')
    expect(readAnswer('{"plan":{"status":"unavailable"}}').kind).toBe('failed')
    expect(readAnswer('{"plan":{"status":"not_applicable"}}').kind).toBe('none')
    const text = answer(1, 2, RESET, [{ label: 'Weekly · X', percentUsed: 3 }, { label: 'Weekly · Y' }])
    expect(readAnswer(text)).toMatchObject({ windows: [{ id: 'all' }, { id: 'fable' }] })
    expect(readOwn([{ kind: 'five_hour', percentUsed: 3, resetsAt: new Date(RESET).toISOString() }])).toEqual(
      [],
    )
    expect(cleanHistory({ weeks: [{ reset: 1, w: { all: 'x' } }, null, 4] }).weeks).toEqual([])
    expect(cleanHistory('x')).toEqual(NO_HISTORY)
  })
})

test('a reading is due hourly, as the week ends, and soon after', async () => {
  const history = withReading(NO_HISTORY, both(1, 1), NOW)
  const due = (now: number, read: number, more = {}) => isDue(history, { ...NO_LEASE, read, ...more }, now)
  expect(due(NOW + 59 * MINUTE, NOW)).toBe(false)
  expect(due(NOW + 60 * MINUTE, NOW)).toBe(true)
  expect(due(RESET - 9 * MINUTE, RESET - 11 * MINUTE)).toBe(true)
  expect(due(RESET - 5 * MINUTE, RESET - 9 * MINUTE)).toBe(false)
  expect(due(RESET - 30_000, RESET - 11 * MINUTE)).toBe(false)
  expect(due(RESET + 2 * MINUTE, RESET - 9 * MINUTE)).toBe(true)
  const wait = (now: number, failed: number, why: '' | 'none' = '') =>
    isWaiting(history, { ...NO_LEASE, read: NOW, failed, why }, now)
  expect(wait(NOW + 69 * MINUTE, NOW + HOUR)).toBe(true)
  expect(wait(NOW + 70 * MINUTE, NOW + HOUR)).toBe(false)
  expect(wait(NOW + 110 * MINUTE, NOW + HOUR, 'none')).toBe(true)
  expect(wait(RESET - 6 * MINUTE, RESET - 9 * MINUTE)).toBe(false)
})

const START = { cwd: '/work/shop', surface: 'desktop', isInteractive: true } as const
const own = ($: Engine, p: number) =>
  $.session.measure({
    context: { tokens: 0, windowTokens: 1, percentUsed: 0 },
    rateLimits: [{ kind: 'seven_day', percentUsed: p, resetsAt: new Date(RESET).toISOString() }],
    changed: ['rateLimits'],
  } as never)
const weeksIn = (stored: Map<string, unknown>) =>
  (stored.get('usage:weeks') as History | undefined)?.weeks ?? []

describe('an open chat', () => {
  test('reads by itself while idle, once an hour, and never the text of the answer', async ($, on) => {
    const { state, clock, of, stored } = world(on)
    state.usage = answer(62, 41)
    await $.session.start(START)
    await clock.advance(15_000)
    expect(of('usage')).toHaveLength(1)
    await clock.advance(30 * MINUTE)
    expect(of('usage')).toHaveLength(1)
    state.usage = answer(63, 41)
    await clock.advance(31 * MINUTE)
    expect(of('usage')).toHaveLength(2)
    expect(weeksIn(stored)).toMatchObject([{ w: { all: { p: 63 }, fable: { p: 41 } } }])
    expect(JSON.stringify([...stored].filter(([key]) => key.startsWith('usage')))).not.toContain('context')
  })

  test('leaves the reading to the chat that has it, and takes over when that one is gone', async ($, on) => {
    const { state, clock, of } = world(on, {
      store: { 'usage:lease': { by: 'other', until: NOW + 2 * MINUTE, read: 0, failed: 0, why: '' } },
    })
    state.usage = answer(1, 1)
    await $.session.start(START)
    await clock.advance(MINUTE)
    expect(of('usage')).toHaveLength(0)
    await clock.advance(2 * MINUTE)
    expect(of('usage')).toHaveLength(1)
  })

  test('waits ten minutes after a failure', async ($, on) => {
    const { state, clock, of } = world(on)
    state.usage = 'oops'
    await $.session.start(START)
    await clock.advance(9 * MINUTE)
    expect(of('usage')).toHaveLength(1)
    await clock.advance(2 * MINUTE)
    expect(of('usage')).toHaveLength(2)
  })

  test('does not read as a run without a person', async ($, on) => {
    const { state, clock, of, stored } = world(on, { env: { CLAUDE_CODE_CHILD_SESSION: '1' } })
    state.usage = answer(1, 1)
    await $.session.start(START)
    await clock.advance(5 * MINUTE)
    await own($, 5)
    expect(of('usage')).toEqual([])
    expect(weeksIn(stored)).toEqual([])
  })

  test('uses its own number where the tool is refused, and never holds back Fable with it', async ($, on) => {
    const { state, clock, of, stored } = world(on)
    state.usage = answer(20, 10)
    state.isUsageDenied = true
    await $.session.start(START)
    await clock.advance(MINUTE)
    expect(of('usage')).toEqual([])
    await own($, 12.4)
    expect(weeksIn(stored)).toMatchObject([{ w: { all: { p: 12 } } }])
    await own($, 13)
    expect(weeksIn(stored)[0]?.w.all?.p).toBe(12)
    state.isUsageDenied = false
    await clock.advance(2 * MINUTE)
    expect(weeksIn(stored)).toMatchObject([{ w: { all: { p: 20 }, fable: { p: 10 } } }])
  })
})

const LONG: History = {
  v: 1,
  names: { all: 'all models', fable: 'Fable', opus: 'Opus' },
  weeks: Array.from({ length: 12 }, (_, n) => ({
    reset: RESET - (n + 1) * WEEK,
    from: RESET - (n + 2) * WEEK + HOUR,
    w: {
      all: { p: 95 - n, at: RESET - (n + 1) * WEEK - 8 * MINUTE },
      ...(n < 3 ? { fable: { p: 30, at: RESET - (n + 1) * WEEK - (n === 1 ? 3 * HOUR : 8 * MINUTE) } } : {}),
      ...(n === 5 ? { opus: { p: 7, at: RESET - (n + 1) * WEEK - 8 * MINUTE } } : {}),
    },
  })),
}

for (const surface of ['desktop', 'terminal', 'vscode'] as const)
  describe(`the page on ${surface}`, () => {
    test('says what it knows, from empty to a kept history', async ($, on) => {
      const { state, stored, clock } = world(on)
      await $.session.start({ ...START, surface })
      const ui = await $.ui.mount({ ...PANE(), surface })
      const has = async (text: RegExp) => (await ui.find({ type: 'Text', text })) !== undefined
      await ui.press({ key: 'tab-usage' })
      expect(await has(/All chats and projects/)).toBe(true)
      expect(await has(/shop › /)).toBe(false)
      expect(await has(/comes with the next answer/)).toBe(true)

      state.usage = 'oops'
      await clock.advance(MINUTE)
      await ui.press({ key: 'usage-refresh' })
      expect(await has(/Could not read at/)).toBe(true)

      state.usage = answer(62, 41)
      await ui.press({ key: 'usage-refresh' })
      expect(await has(/^62%$/)).toBe(true)
      expect(await has(/^41%$/)).toBe(true)
      expect(await has(/in 1 d 23 h/)).toBe(true)
      expect(await has(/History starts now/)).toBe(true)
      await ui.press({ key: 'usage-refresh' })
      expect(await has(/Read just now/)).toBe(true)

      stored.set('usage:weeks', { ...LONG, weeks: [...weeksIn(stored), ...LONG.weeks] })
      await clock.advance(15_000)
      expect(await ui.findAll({ type: 'Text', text: /^\w{3} \d\d:\d\d$/ })).toHaveLength(8)
      expect(await has(/^95%$/)).toBe(true)
      expect(await has(/^—$/)).toBe(true)
      expect(await has(/^30%\*$/)).toBe(true)
      expect(await has(/^\* Fable \(/)).toBe(true)
      expect(await ui.find({ text: /Remove/ })).toBe(undefined)
      await ui.press({ key: 'lang' })
      expect(await has(/最后一次读取之后/)).toBe(true)
      await ui.unmount()
    })
  })

test('the large view shows every week and model, and one week can be taken out', async ($, on) => {
  const { stored } = world(on, { store: { 'usage:weeks': LONG } })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...PANE('full'), surface: 'desktop' })
  await ui.press({ key: 'tab-usage' })
  expect(await ui.find({ key: 'refresh' })).toBe(undefined)
  expect(await ui.findAll({ type: 'Button', text: /Remove/ })).toHaveLength(12)
  expect(await ui.find({ type: 'Text', text: /^Opus$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /New week, not read yet/ })).toBeDefined()
  const reset = LONG.weeks[4]?.reset ?? 0
  await ui.press({ key: `forget-${reset}` })
  await ui.press({ key: 'cancel' })
  expect(weeksIn(stored)).toHaveLength(12)
  await ui.press({ key: `forget-${reset}` })
  // Another chat saves in the meantime.
  stored.set('usage:weeks', withReading(LONG, both(5, 5), NOW))
  await ui.press({ key: 'go' })
  expect(weeksIn(stored)).toHaveLength(12)
  expect(weeksIn(stored).some(one => one.reset === reset)).toBe(false)
  expect(weeksIn(stored).some(one => one.reset === RESET)).toBe(true)
  await ui.unmount()
})
