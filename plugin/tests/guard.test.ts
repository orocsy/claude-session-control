import { describe, expect, test } from 'claude-code/testing'

import type { Start } from '../hooks/guard'
import { judge } from '../hooks/guard'
import type { Layers } from '../hooks/plan'
import { OTHERS } from '../hooks/plan'
import { family, modelName } from '../hooks/words'

const LAYERS: Layers = {
  project: {
    'role.builder.name': 'Builder',
    'role.builder.model': 'sonnet',
    'role.mine.name': 'Mine',
    'role.mine.model': 'haiku',
    [OTHERS]: 'haiku',
    'limit.atOnce': '2',
    'limit.depth': '1',
  },
  chat: {},
}
const start = (change: Partial<Start>): Start => ({
  type: 'general-purpose',
  tier: 'core',
  asked: undefined,
  parentModel: 'claude-opus-5-6',
  isFork: false,
  isResume: false,
  depth: 1,
  ...change,
})

describe('the model of a start', () => {
  test('a role gets its own, whatever the chat asked for', async () => {
    const verdict = judge(LAYERS, start({ type: 'session-control:builder', tier: 'user', asked: 'opus' }), 0)
    expect(verdict).toEqual({ role: 'builder', isNoRole: false, model: 'sonnet', isChanged: true })
  })

  test('a role the chat names no model for counts as followed', async () => {
    const verdict = judge(LAYERS, start({ type: 'session-control:builder', tier: 'user' }), 0)
    expect(verdict).toEqual({ role: 'builder', isNoRole: false, model: 'sonnet', isChanged: false })
  })

  test('everyone else covers the built-in types only', async () => {
    expect(judge(LAYERS, start({}), 0)).toMatchObject({ isNoRole: true, model: 'haiku', isChanged: true })
    // An agent the person wrote keeps the model it was written with.
    expect(judge(LAYERS, start({ type: 'duo', tier: 'user' }), 0)).toEqual({
      role: null,
      isNoRole: false,
      model: '',
      isChanged: false,
    })
  })

  test("an agent file with a role's name takes the role's model", async () => {
    expect(judge(LAYERS, start({ type: 'mine', tier: 'user' }), 0)).toMatchObject({
      role: 'mine',
      model: 'haiku',
    })
    // A built-in type of that name is not the role.
    expect(judge(LAYERS, start({ type: 'mine', tier: 'core' }), 0)).toMatchObject({ role: null })
  })

  test('a fork and a resumed member are left on their model', async () => {
    expect(judge(LAYERS, start({ type: 'fork', isFork: true }), 0)).toMatchObject({
      model: '',
      isNoRole: false,
    })
    expect(
      judge(LAYERS, start({ type: 'session-control:builder', tier: 'user', isResume: true }), 0),
    ).toMatchObject({
      model: '',
    })
  })

  test('a role that was removed counts as no role', async () => {
    expect(judge(LAYERS, start({ type: 'session-control:gone', tier: 'user' }), 0)).toMatchObject({
      role: null,
      isNoRole: true,
      model: 'haiku',
    })
  })
})

describe('refusals', () => {
  test('at the limit, not under it', async () => {
    expect(judge(LAYERS, start({}), 1).deny).toBe(undefined)
    expect(judge(LAYERS, start({}), 2)).toMatchObject({ why: 'atOnce', limit: '2' })
    expect(judge(LAYERS, start({ isResume: true }), 2)).toMatchObject({ why: 'atOnce' })
  })

  test('deeper than allowed', async () => {
    expect(judge(LAYERS, start({ depth: 2 }), 0)).toMatchObject({ why: 'depth', limit: '1' })
    expect(judge(LAYERS, start({ depth: 2, isResume: true }), 0).deny).toBe(undefined)
  })

  test('no role, only when the strategy says so', async () => {
    const strict: Layers = { ...LAYERS, chat: { 'limit.noRole': 'refuse' } }
    expect(judge(strict, start({}), 0)).toMatchObject({ why: 'noRole' })
    expect(judge(strict, start({ type: 'session-control:builder', tier: 'user' }), 0).deny).toBe(undefined)
    expect(judge(strict, start({ type: 'fork', isFork: true }), 0).deny).toBe(undefined)
    expect(judge(strict, start({ type: 'duo', tier: 'user' }), 0).deny).toBe(undefined)
  })

  test('nothing without a strategy', async () => {
    expect(judge({ project: {}, chat: {} }, start({ depth: 3 }), 60)).toEqual({
      role: null,
      isNoRole: true,
      model: '',
      isChanged: false,
    })
  })
})

test('model ids and aliases of one family are the same', async () => {
  expect(family('claude-haiku-5-5')).toBe('haiku')
  expect(family('opus')).toBe('opus')
  expect(family('some-other-model')).toBe('some-other-model')
  expect(modelName('claude-haiku-5-5')).toBe('Haiku 5.5')
  expect(modelName('claude-opus-5-6[1m]')).toBe('Opus 5.6')
  expect(modelName('sonnet')).toBe('Sonnet')
})
