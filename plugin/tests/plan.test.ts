import { describe, expect, test } from 'claude-code/testing'

import type { Layers, Pending } from '../hooks/plan'
import {
  OTHERS,
  addRole,
  applyTo,
  changes,
  cleanPlan,
  inForce,
  removeRole,
  roleIds,
  saved,
  setValue,
  shown,
  toggleWay,
  undoing,
  waysOn,
  withFirstLimits,
} from '../hooks/plan'
import { listing, say, wordsFor } from '../hooks/words'

const NONE: Layers = { project: {}, chat: {} }
const TEAM: Layers = {
  project: {
    'way.review': 'on',
    'role.builder.name': '@r_builder',
    'role.builder.model': 'sonnet',
    'role.reviewer.name': '@r_reviewer',
    'role.reviewer.model': 'opus',
    'limit.atOnce': '4',
  },
  chat: {},
}
const typeOf = (id: string) => `session-control:${id}`

describe('layers', () => {
  test('a chat value wins over the project, and the project over the default', async () => {
    const both: Layers = { ...TEAM, chat: { 'role.builder.model': 'opus' } }
    expect(saved(both, 'role.builder.model', 'chat')).toEqual({ v: 'opus', src: 'chat' })
    expect(saved(both, 'role.builder.model', 'project')).toEqual({ v: 'sonnet', src: 'project' })
    expect(saved(both, 'limit.depth', 'chat')).toEqual({ v: '', src: 'default' })
  })

  test('"default" in a chat goes back to Claude Code, whatever the project says', async () => {
    const back: Layers = { ...TEAM, chat: { 'limit.atOnce': 'default', 'way.review': 'off' } }
    expect(inForce(TEAM, 'limit.atOnce')).toBe('4')
    expect(inForce(back, 'limit.atOnce')).toBe('')
    expect(waysOn(back)).toEqual([])
  })

  test('taking a value back shows what is under it', async () => {
    const both: Layers = { ...TEAM, chat: { 'role.builder.model': 'opus' } }
    const pending = setValue(both, {}, 'chat', 'role.builder.model', '')
    expect(pending).toEqual({ 'role.builder.model': null })
    expect(shown(both, pending, 'role.builder.model', 'chat')).toEqual({
      v: 'sonnet',
      src: 'project',
      isChanged: true,
    })
  })

  test('a value set back to the stored one is no change', async () => {
    let pending: Pending = setValue(TEAM, {}, 'project', 'limit.atOnce', '8')
    expect(pending).toEqual({ 'limit.atOnce': '8' })
    pending = setValue(TEAM, pending, 'project', 'limit.atOnce', '4')
    expect(pending).toEqual({})
  })
})

describe('what is read from disk', () => {
  test('keeps known values and drops the rest', async () => {
    expect(
      cleanPlan({
        'way.review': 'on',
        'way.unknown': 'on',
        'role.builder.name': '  Two\nlines  ',
        'role.builder.model': 'gpt',
        'role.Bad Id.name': 'x',
        'role.a.b.name': 'x',
        'limit.atOnce': 4,
        'limit.depth': '1',
        [OTHERS]: 'haiku',
        note: 'Keep it short.',
        __proto__: 'x',
      }),
    ).toEqual({
      'way.review': 'on',
      'role.builder.name': 'Two lines',
      'limit.depth': '1',
      [OTHERS]: 'haiku',
      note: 'Keep it short.',
    })
  })

  test('answers an empty strategy for what is not one', async () => {
    for (const raw of [undefined, null, 'x', 3, ['a']]) expect(cleanPlan(raw)).toEqual({})
  })
})

describe('ways and roles', () => {
  test('turning a way on brings its roles and the first limits', async () => {
    const pending = withFirstLimits(NONE, {}, toggleWay(NONE, {}, 'project', 'search'), 'project')
    expect(pending).toEqual({
      'limit.atOnce': '4',
      'limit.depth': '1',
      'way.search': 'on',
      'role.finder.name': '@r_finder',
      'role.finder.desc': '@rd_finder',
      'role.finder.model': 'haiku',
      'role.finder.tools': 'read',
    })
    expect(changes(NONE, pending, 'project').map(change => change.kind)).toEqual(['key', 'key', 'key', 'add'])
  })

  test('a role that is there keeps its values when a way needs it', async () => {
    const off: Layers = { project: { ...TEAM.project }, chat: {} }
    const pending = toggleWay(off, toggleWay(off, {}, 'project', 'review'), 'project', 'review')
    expect(pending).toEqual({})
  })

  test('a chat can turn a project way off for itself, and back', async () => {
    const off = toggleWay(TEAM, {}, 'chat', 'review')
    expect(off).toEqual({ 'way.review': 'off' })
    expect(toggleWay(TEAM, off, 'chat', 'review')).toEqual({})
  })

  test('removing a role takes its values and the way that needs it', async () => {
    const pending = removeRole(TEAM, {}, 'project', 'reviewer')
    expect(pending).toEqual({ 'role.reviewer.name': null, 'role.reviewer.model': null, 'way.review': null })
    const { plan } = applyTo(TEAM.project, pending)
    expect(roleIds({ project: plan, chat: {} })).toEqual(['builder'])
  })

  test('new roles never take an id that is in use', async () => {
    const draft = { template: '', name: 'Builder', desc: '' }
    expect(addRole(TEAM, {}, 'project', draft)).toEqual({ 'role.builder-2.name': 'Builder' })
    const chinese = addRole(TEAM, {}, 'project', { template: 'tester', name: '测试员', desc: '' })
    expect(Object.keys(chinese)).toEqual([
      'role.role-1.name',
      'role.role-1.desc',
      'role.role-1.model',
      'role.role-1.tools',
    ])
  })

  test('undo puts back exactly the values that were changed', async () => {
    const pending: Pending = { 'limit.atOnce': '8', 'way.search': 'on', 'role.builder.model': null }
    const { plan, before } = applyTo(TEAM.project, pending)
    const later = applyTo({ ...plan, note: 'set by another chat' }, before).plan
    expect(later).toEqual({ ...TEAM.project, note: 'set by another chat' })
  })
})

describe('undo', () => {
  test('never takes the rules from a role another chat changed since', async () => {
    const pending = toggleWay(NONE, {}, 'project', 'review')
    const { plan, before } = applyTo({}, pending)
    const after = Object.fromEntries(Object.keys(before).map(key => [key, plan[key] ?? null]))
    const renamed = { ...plan, 'role.reviewer.name': 'Auditor' }
    const left = applyTo(renamed, undoing(renamed, before, after)).plan
    expect(left).toEqual({
      'role.reviewer.name': 'Auditor',
      'role.reviewer.desc': plan['role.reviewer.desc'],
      'role.reviewer.model': plan['role.reviewer.model'],
      'role.reviewer.tools': 'run',
    })
    // The same for a value that was added to a role this change made.
    const added = { ...plan, 'role.builder.effort': 'high' }
    expect(applyTo(added, undoing(added, before, after)).plan['role.builder.name']).toBe('@r_builder')
    expect(applyTo(plan, undoing(plan, before, after)).plan).toEqual({})
  })
})

describe('words for the chat', () => {
  test('name the types the chat can start, in both languages', async () => {
    for (const lang of ['zh', 'en'] as const) {
      const words = wordsFor(lang, TEAM, typeOf)
      expect(words).toContain('session-control:reviewer')
      expect(words).toContain('session-control:builder')
      expect(words).toContain(say(lang, 'r_builder'))
    }
  })

  test("are empty without a strategy, and carry the person's own line", async () => {
    expect(wordsFor('en', NONE, typeOf)).toBe('')
    expect(wordsFor('en', { project: { note: 'Be brief.' }, chat: { note: 'default' } }, typeOf)).toBe('')
    expect(wordsFor('en', { project: { note: 'Be brief.' }, chat: {} }, typeOf)).toBe('Be brief.')
  })

  test('a value that looks like a slot is shown as it is', async () => {
    expect(say('en', 'eChanged', '{1}', 'a', 'b')).toBe(
      '{1} started: the chat asked for a, the strategy gave b.',
    )
  })

  test('the listing says where each value comes from', async () => {
    const text = listing('en', { ...TEAM, chat: { 'limit.atOnce': '2' } }, { atOnce: 64, depth: 3 }, 'words')
    expect(text).toContain('At most how many at once: 2 (This chat only)')
    expect(text).toContain('"Reviewer": Model: Opus (Project)')
  })
})
