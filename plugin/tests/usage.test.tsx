import type { Engine } from 'claude-code/testing'
import { describe, expect, test } from 'claude-code/testing'

import type { History, Lease } from '../types'
import type { Window } from '../hooks/usage'
import {
  HOUR,
  MINUTE,
  NO_HISTORY,
  NO_LEASE,
  WEEK,
  cleanHistory,
  cleanLease,
  idOf,
  isDue,
  isOverlapped,
  isWaiting,
  notLower,
  toStore,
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
    expect(withReading(now, both(40, 20), NOW + HOUR - 30_000)).toBe(now)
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

test('a five hour window named like the weekly one is left out', async () => {
  const now = withReading(NO_HISTORY, both(50, 1), NOW)
  const five = { ...win('all', 9), isWeekly: false }
  expect(withReading(now, [...both(51, 2), five], NOW + HOUR).weeks[0]?.w.all?.p).toBe(51)
})

test('of two weeks read at once, the one for all models is this week', async () => {
  const now = withReading(NO_HISTORY, [win('all', 5), win('fable', 6, RESET + 5 * HOUR)], NOW)
  expect(split(now, NOW).current?.reset).toBe(RESET)
})

test('a model not named weekly is kept beside those that are', async () => {
  const opus = { ...win('opus', 7), isWeekly: false }
  expect(Object.keys(withReading(NO_HISTORY, [...both(1, 2), opus], NOW).weeks[0]?.w ?? {})).toContain('opus')
})

test('one number that does not read hides neither its week nor itself', async () => {
  const raw = {
    v: 1,
    names: {},
    weeks: [{ reset: RESET, from: NOW, w: { all: { p: 5, at: NOW }, odd: 'x' } }],
  }
  const next = withReading(cleanHistory(raw), both(6, 7), NOW + HOUR)
  expect(next.weeks).toHaveLength(1)
  expect(toStore(raw, next)).toMatchObject({ weeks: [{ w: { all: { p: 6 }, fable: { p: 7 }, odd: 'x' } }] })
  expect(toStore(raw, NO_HISTORY)).toMatchObject({ weeks: [] })
})

test('a slow save does not take a newer number for a wrong clock', async () => {
  const now = withReading(NO_HISTORY, both(9, 9), NOW + 2 * MINUTE)
  expect(withReading(now, both(3, 3), NOW, NOW + 2 * MINUTE)).toBe(now)
})

test('a number said again does not lower the week', async () => {
  const now = withReading(NO_HISTORY, both(9, 9), NOW)
  expect(notLower(now, [win('all', 8)])).toEqual([])
  expect(notLower(now, [win('all', 9)])).toHaveLength(1)
})

test('times from a clock that ran ahead count for nothing', async () => {
  const ahead = withReading(NO_HISTORY, both(9, 9), NOW + 24 * HOUR)
  expect(withReading(ahead, both(3, 3), NOW).weeks[0]?.w.all).toEqual({ p: 3, at: NOW })
  const lease = cleanLease({ by: 'x', until: NOW + HOUR, read: NOW + HOUR, failed: NOW + HOUR }, NOW)
  expect(lease).toMatchObject({ until: 0, read: 0, failed: 0 })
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
const own = ($: Engine, p: number, isNew = false) =>
  $.session.measure({
    context: { tokens: 0, windowTokens: 1, percentUsed: 0 },
    rateLimits: [{ kind: 'seven_day', percentUsed: p, resetsAt: new Date(RESET).toISOString() }],
    changed: [isNew ? 'rateLimits' : 'context'],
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

  test('never writes over a history it cannot read, and keeps what it does not know', async ($, on) => {
    const later = { v: 2, weeks: { some: 'thing' } }
    const { state, clock, of, stored, put } = world(on, { store: { 'usage:weeks': later } })
    state.usage = answer(1, 1)
    await $.session.start(START)
    await clock.advance(5 * MINUTE)
    expect(stored.get('usage:weeks')).toEqual(later)
    expect(of('usage')).toHaveLength(1)
    const odd = { reset: 'soon' }
    const week = { ...LONG.weeks[0], extra: 7 }
    put('usage:weeks', { v: 1, names: {}, weeks: [odd, week], more: true })
    await clock.advance(10 * MINUTE)
    expect(stored.get('usage:weeks')).toMatchObject({ more: true })
    expect(weeksIn(stored)).toHaveLength(3)
    expect(weeksIn(stored)).toContainEqual(odd)
    expect(weeksIn(stored)).toContainEqual(week)
  })

  test('saves on top of a quicker chat, and counts a save that fails as a failure', async ($, on) => {
    const { state, clock, of, stored, put } = world(on)
    state.usage = answer(1, 1)
    await $.session.start(START)
    await own($, 1)
    await clock.advance(15_000)
    const now = weeksIn(stored)
    state.usage = answer(2, 2)
    await clock.advance(58 * MINUTE)
    state.onSave = () => {
      state.onSave = () => put('usage:weeks', { ...LONG, weeks: [...now, ...LONG.weeks] })
    }
    await clock.advance(3 * MINUTE)
    expect(weeksIn(stored)).toHaveLength(13)
    expect(weeksIn(stored).find(one => one.reset === RESET)?.w.all?.p).toBe(2)
    const before = of('usage').length
    await clock.advance(58 * MINUTE)
    // The claim is saved, then the history is not.
    state.onSave = () => {
      state.onSave = () => {
        throw new Error('locked')
      }
    }
    await clock.advance(9 * MINUTE)
    expect(of('usage').length).toBe(before + 1)
    expect((stored.get('usage:lease') as Lease).failed).toBeGreaterThan(0)
    expect(weeksIn(stored)).toHaveLength(13)
    await clock.advance(4 * MINUTE)
    expect(of('usage').length).toBe(before + 2)
    expect((stored.get('usage:lease') as Lease).failed).toBe(0)
  })

  test('goes on reading after an answer that never came', async ($, on) => {
    const { state, clock, of, stored } = world(on)
    state.usage = answer(4, 4)
    state.isUsageLost = true
    await $.session.start(START)
    await clock.advance(2 * MINUTE)
    expect(weeksIn(stored)).toEqual([])
    state.isUsageLost = false
    await clock.advance(11 * MINUTE)
    expect(of('usage')).toHaveLength(2)
    expect(weeksIn(stored)).toHaveLength(1)
  })

  test('gives way to a chat that claims at the same moment', async ($, on) => {
    const { state, clock, of, put } = world(on)
    state.usage = answer(1, 1)
    await $.session.start(START)
    await clock.advance(14_000)
    state.onSave = () => put('usage:lease', { ...NO_LEASE, by: 'other', until: NOW + 2 * MINUTE })
    await clock.advance(MINUTE)
    expect(of('usage')).toHaveLength(0)
  })

  test('reads what a turn used once it ends, when the last reading is ten minutes old', async ($, on) => {
    const { state, clock, of } = world(on)
    state.usage = answer(1, 1)
    await $.session.start(START)
    await clock.advance(15_000)
    const end = async () => {
      await $.turn.complete({ reason: 'answer' } as never)
      await clock.advance(2000)
    }
    await end()
    expect(of('usage')).toHaveLength(1)
    await clock.advance(10 * MINUTE)
    await end()
    expect(of('usage')).toHaveLength(2)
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

  for (const env of [{ CLAUDE_CODE_CHILD_SESSION: '1' }, { CLAUDE_CODE_ENTRYPOINT: 'sdk-cli' }] as Record<
    string,
    string
  >[])
    test(`does not read as a run without a person (${Object.keys(env)[0]})`, async ($, on) => {
      const { state, clock, of, stored } = world(on, { env })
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
      expect(await has(/once it has ended/)).toBe(true)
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
  const { stored, state, put } = world(on, { store: { 'usage:weeks': LONG } })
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
  // Another chat saves between this one's look and its save.
  state.onSave = () => put('usage:weeks', withReading(LONG, both(5, 5), NOW))
  await ui.press({ key: 'go' })
  expect(weeksIn(stored)).toHaveLength(12)
  expect(weeksIn(stored).some(one => one.reset === reset)).toBe(false)
  expect(weeksIn(stored).some(one => one.reset === RESET)).toBe(true)
  await ui.unmount()
})

for (const lang of ['zh', 'en'] as const)
  test(`every state has its words (${lang})`, async ($, on) => {
    const t = lang === 'zh'
    const { state, clock, put } = world(on, { store: { lang } })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE(), surface: 'terminal' })
    const has = async (text: RegExp) => (await ui.find({ type: 'Text', text })) !== undefined
    await ui.press({ key: 'tab-usage' })
    expect(await has(t ? /只有桌面应用能读到/ : /only the desktop app shows/)).toBe(true)

    state.usage = JSON.stringify({ plan: { status: 'not_applicable' } })
    await clock.advance(MINUTE)
    await ui.press({ key: 'usage-refresh' })
    expect(await has(t ? /没有套餐额度/ : /no plan limits/)).toBe(true)

    // A number that came later wins over the old failure.
    await clock.advance(5 * MINUTE)
    await own($, 33)
    expect(await has(/^33%$/)).toBe(true)
    expect(await has(t ? /没有套餐额度/ : /no plan limits/)).toBe(false)

    // Set back or ahead by hand: days of 15 second ticks would take too long.
    const show = async (weeks: History['weeks']) => {
      const now = NOW + 6 * MINUTE
      put('usage:lease', { ...NO_LEASE, read: now })
      put('usage:weeks', { v: 1, names: {}, weeks })
      await clock.advance(15_000)
    }
    const at = NOW - 3 * HOUR
    const now = { reset: RESET, from: at, w: { all: { p: 91, at } } }
    const moved = { reset: RESET - 24 * HOUR, from: at - WEEK, w: { all: { p: 8, at: at - HOUR } } }
    await show([now, moved])
    expect(await has(/^91%$/)).toBe(true)
    expect(await has(t ? /和另一周重叠/ : /overlaps another week/)).toBe(true)
    expect((await ui.find({ type: 'Text', text: t ? /读的$/ : /^read / }))?.props.color).toBe('warning')
    await show([{ ...now, reset: NOW + 5 * MINUTE }])
    expect(await has(t ? /新的一周，还没读到/ : /New week, not read yet/)).toBe(true)
    await ui.unmount()
  })

test('the large view in a narrow window says what it leaves out, and keeps Remove', async ($, on) => {
  world(on, { store: { 'usage:weeks': LONG } })
  await $.session.start(START)
  const pane = PANE('full')
  const ui = await $.ui.mount({ ...pane, props: { ...pane.props, bodyColumns: 60 }, surface: 'terminal' })
  await ui.press({ key: 'tab-usage' })
  expect(await ui.find({ type: 'Text', text: /shows 1 more/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Opus$/ })).toBe(undefined)
  expect(await ui.findAll({ type: 'Button', text: /Remove/ })).toHaveLength(12)
  await ui.unmount()
})
