import { describe, expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { CHAT, NOW, PROJECT, TEAM, world } from './world'

const PROMPT = { text: 'go', wait: true, origin: { kind: 'composer' } } as const
const START = { cwd: '/work/shop', surface: 'desktop', isInteractive: true } as const
const spawn = (type: string, tier: 'core' | 'user', more: object = {}) =>
  ({
    tool_use_id: 't1',
    prompt: 'do it',
    description: 'a task',
    subagentType: type,
    provider: { plugin: tier === 'core' ? 'engine' : 'user', tier },
    parentModel: 'claude-opus-5-6',
    background: true,
    fork: false,
    ...more,
  }) as const
const turn = (id: string, agentId?: string) => ({ turnId: id, text: 'go', ...(agentId ? { agentId } : {}) })

describe('starting a chat', () => {
  test('registers the roles of the strategy with their settings', async ($, on) => {
    const { of } = world(on, { store: { [PROJECT]: TEAM } })
    await $.session.start(START)
    const roles = of('register')
    expect(roles.map(role => role.name)).toEqual(['builder', 'reviewer', 'finder'])
    expect(roles[0]).toMatchObject({ model: 'sonnet' })
    expect(roles[1]).toMatchObject({ disallowedTools: ['Edit', 'Write', 'NotebookEdit'] })
    expect(roles[2]).toMatchObject({ model: 'haiku', autoCompactWindow: 150000 })
    expect(roles[2]?.tools).toContain('Bash')
    expect(roles[2]?.tools).not.toContain('Edit')
  })

  test('leaves a role to an agent file of the same name', async ($, on) => {
    const { of } = world(on, {
      store: { [PROJECT]: TEAM },
      files: { '/work/shop/.claude/agents/check.md': '---\nname: reviewer\nmodel: haiku\n---\nx' },
    })
    await $.session.start(START)
    expect(of('register').map(role => role.name)).toEqual(['builder', 'finder'])
  })

  test('gives the chat the words once, and again only when they change or after a compaction', async ($, on) => {
    const { told } = world(on, { store: { [PROJECT]: TEAM } })
    await $.session.start(START)
    await $.turn.start(turn('1'))
    await $.turn.start(turn('2'))
    expect(told()).toHaveLength(1)
    expect(told()[0]).toContain('session-control:reviewer')

    await $.session.compact({ trigger: 'auto', messages: [{ role: 'user', text: 'all', toolUses: [] }] })
    await $.turn.start(turn('3'))
    expect(told()).toHaveLength(2)
  })

  test('has the roles and the words ready before the turn begins', async ($, on) => {
    const { told, of, stored } = world(on)
    await $.session.start(START)
    expect(of('register')).toEqual([])
    // Another chat sets a strategy for the project, then a prompt comes in here.
    stored.set(PROJECT, TEAM)
    await $.prompt.submit(PROMPT)
    expect(of('register').map(role => role.name)).toEqual(['builder', 'reviewer', 'finder'])
    expect(told()).toHaveLength(1)
    await $.turn.start(turn('1'))
    expect(told()).toHaveLength(1)
  })

  test('sees within seconds what another chat changed, and hears only what holds in the end', async ($, on) => {
    const { told, of, stored, clock } = world(on)
    await $.session.start(START)
    stored.set(PROJECT, TEAM)
    await clock.advance(15_000)
    expect(of('register')).toHaveLength(3)
    stored.set(PROJECT, { plan: { note: 'Be brief.' }, at: NOW })
    await clock.advance(30_000)
    expect(told()).toEqual([])
    await $.prompt.submit(PROMPT)
    expect(told()).toHaveLength(1)
    expect(told()[0]).toContain('Be brief.')
  })

  test('is not told the strategy is off while its limits hold', async ($, on) => {
    const { told, stored } = world(on, {
      store: { [PROJECT]: { plan: { note: 'Be brief.', 'limit.atOnce': '2' }, at: NOW } },
    })
    await $.session.start(START)
    await $.prompt.submit(PROMPT)
    stored.set(PROJECT, { plan: { 'limit.atOnce': '2' }, at: NOW })
    await $.prompt.submit(PROMPT)
    expect(told()[1]).toContain('Its limits still hold')
    stored.set(PROJECT, { plan: {}, at: NOW })
    await $.prompt.submit(PROMPT)
    expect(told()).toHaveLength(2)
  })

  test('says nothing and changes nothing without a strategy', async ($, on) => {
    const { told, of } = world(on)
    await $.session.start(START)
    await $.turn.start(turn('1'))
    expect(await $.agent.spawn(spawn('general-purpose', 'core'))).toMatchObject({ agentId: 'a1' })
    expect(told()).toEqual([])
    expect(of('register')).toEqual([])
    expect(of('spawn')).toEqual([{ what: 'spawn', type: 'general-purpose', model: undefined }])
  })
})

describe('starts', () => {
  test("run on the role's model and stop at the limit", async ($, on) => {
    const { of, agents } = world(on, { store: { [PROJECT]: TEAM } })
    await $.session.start(START)
    expect(await $.agent.spawn(spawn('session-control:builder', 'user', { model: 'opus' }))).toMatchObject({
      model: 'claude-sonnet-5-5',
    })
    await $.agent.spawn(spawn('Explore', 'core'))
    const third = await $.agent.spawn(spawn('Explore', 'core'))
    expect(third.deny).toContain('allows 2')
    expect(of('spawn')).toHaveLength(2)

    // Room again once one has ended.
    const [first] = agents
    if (first !== undefined) first.status = 'completed'
    expect((await $.agent.spawn(spawn('Explore', 'core'))).deny).toBe(undefined)
  })

  test('hold the limit when several start in the same moment', async ($, on) => {
    const { of } = world(on, { store: { [PROJECT]: TEAM } })
    await $.session.start(START)
    const all = await Promise.all([1, 2, 3, 4, 5].map(() => $.agent.spawn(spawn('Explore', 'core'))))
    expect(all.filter(one => one.deny === undefined)).toHaveLength(2)
    expect(of('spawn')).toHaveLength(2)
  })

  test('hold the limit also when a first decision never ends', async ($, on) => {
    const { of, state, clock } = world(on, {
      store: { [PROJECT]: { plan: { 'limit.atOnce': '1' }, at: NOW } },
    })
    await $.session.start(START)
    state.lostLists = 1
    void $.agent.spawn(spawn('Explore', 'core')).catch(() => undefined)
    const rest = Promise.all([1, 2, 3].map(() => $.agent.spawn(spawn('Explore', 'core'))))
    // All three stop waiting together and look at the same list.
    let open = (): void => {}
    state.listGate = new Promise<void>(resolve => {
      open = resolve
    })
    await clock.advance(5_000)
    for (let n = 0; n < 200 && state.waiting < 3; n += 1) await clock.advance(0)
    expect(state.waiting).toBe(3)
    open()
    expect((await rest).filter(one => one.deny === undefined)).toHaveLength(1)
    expect(of('spawn')).toHaveLength(1)
  })

  test('give the place back when Claude Code itself refuses one', async ($, on) => {
    const { state } = world(on, { store: { [PROJECT]: { plan: { 'limit.atOnce': '1' }, at: NOW } } })
    await $.session.start(START)
    state.spawnDeny = 'no'
    expect((await $.agent.spawn(spawn('Explore', 'core'))).deny).toBe('no')
    state.spawnDeny = undefined
    expect((await $.agent.spawn(spawn('Explore', 'core'))).deny).toBe(undefined)
  })

  test('count a member that is woken again once, and leave it what it may do', async ($, on) => {
    const { agents, state, stored } = world(on, { store: { [PROJECT]: TEAM } })
    await $.session.start(START)
    const { agentId = '' } = await $.agent.spawn(spawn('session-control:builder', 'user'))
    const [first] = agents
    if (first !== undefined) first.status = 'completed'
    stored.set(PROJECT, { plan: { ...TEAM.plan, 'role.builder.tools': 'read' }, at: NOW })
    let answer = (): void => {}
    state.onSpawn = () =>
      new Promise<void>(resolve => {
        answer = resolve
      })
    const woken = $.agent.spawn(spawn('session-control:builder', 'user', { resume: { agentId } }))
    while (first?.status !== 'running') await Promise.resolve()
    state.onSpawn = undefined
    // Listed as running while its start has not answered yet: one of two places is free.
    expect((await $.agent.spawn(spawn('Explore', 'core'))).deny).toBe(undefined)
    expect((await $.agent.spawn(spawn('Explore', 'core'))).deny).toContain('allows 2')
    answer()
    await woken
    const asked = await $.tool.check({ tool: 'Bash', input: { command: 'x' }, agentId })
    expect(asked).toMatchObject({ decision: 'allow' })
  })

  test('of a member are refused where the depth is 1', async ($, on) => {
    world(on, { store: { [PROJECT]: TEAM } })
    await $.session.start(START)
    const { agentId } = await $.agent.spawn(spawn('session-control:builder', 'user'))
    const nested = await $.agent.spawn(spawn('Explore', 'core', { parentAgentId: agentId }))
    expect(nested.deny).toContain('may not start another')
  })

  for (const isListedLate of [false, true])
    test(`of a member count their depth before its own start has answered (${isListedLate ? 'not listed' : 'listed'})`, async ($, on) => {
      const { state } = world(on, { store: { [PROJECT]: { plan: { 'limit.depth': '2' }, at: NOW } } })
      state.isListedLate = isListedLate
      await $.session.start(START)
      let third: { deny?: string } | undefined
      state.onSpawn = async one => {
        state.onSpawn = async two => {
          third = await $.agent.spawn(spawn('Explore', 'core', { parentAgentId: two }))
        }
        expect((await $.agent.spawn(spawn('Explore', 'core', { parentAgentId: one }))).deny).toBe(undefined)
      }
      await $.agent.spawn(spawn('Explore', 'core'))
      expect(third?.deny).toContain('nest 2 deep')
    })

  test('of a member the panel no longer keeps still count their depth', async ($, on) => {
    const { agents } = world(on, { store: { [PROJECT]: { plan: { 'limit.depth': '2' }, at: NOW } } })
    const one = { type: 'Explore', status: 'running', model: 'claude-opus-5-6', tokenCount: 0 } as const
    agents.push({ ...one, id: 'x1' }, { ...one, id: 'x2', parentId: 'x1' })
    await $.session.start(START)
    expect((await $.agent.spawn(spawn('Explore', 'core', { parentAgentId: 'x1' }))).deny).toBe(undefined)
    expect((await $.agent.spawn(spawn('Explore', 'core', { parentAgentId: 'x2' }))).deny).toContain('nest 2')
  })

  test('follow a change another chat made to the project, from the very next one', async ($, on) => {
    const { stored } = world(on, { store: { [PROJECT]: TEAM } })
    await $.session.start(START)
    await $.agent.spawn(spawn('Explore', 'core'))
    stored.set(PROJECT, { plan: { 'limit.atOnce': '1', 'role._others.model': 'haiku' }, at: NOW })
    expect((await $.agent.spawn(spawn('Explore', 'core'))).deny).toContain('allows 1')
  })

  test('hold the limit after a reload, with members already running', async ($, on) => {
    const { of, agents } = world(on, { store: { [PROJECT]: { plan: { 'limit.atOnce': '4' }, at: NOW } } })
    for (const id of ['x1', 'x2', 'x3'])
      agents.push({ id, type: 'Explore', status: 'running', model: 'claude-opus-5-6', tokenCount: 0 })
    await $.session.start(START)
    const all = await Promise.all([1, 2, 3, 4].map(() => $.agent.spawn(spawn('Explore', 'core'))))
    expect(all.filter(one => one.deny === undefined)).toHaveLength(1)
    expect(of('spawn')).toHaveLength(1)
  })

  test("take this chat's exception over the project", async ($, on) => {
    world(on, { store: { [PROJECT]: TEAM, [CHAT]: { plan: { 'role.builder.model': 'haiku' }, at: NOW } } })
    await $.session.start(START)
    expect(await $.agent.spawn(spawn('session-control:builder', 'user'))).toMatchObject({
      model: 'claude-haiku-5-5',
    })
  })

  test('are refused, with the way out, when the strategy cannot be read', async ($, on) => {
    const { of } = world(on, { isStoreBroken: true })
    const answer = await $.agent.spawn(spawn('Explore', 'core'))
    expect(answer.deny ?? '').toContain('turning the session-control plugin off')
    expect(of('spawn')).toEqual([])
  })

  test('of a workflow pass untouched', async ($, on) => {
    const { of } = world(on, { store: { [PROJECT]: { plan: { 'limit.atOnce': '1' }, at: NOW } } })
    await $.session.start(START)
    for (const agentIndex of [1, 2, 3])
      await $.agent.spawn(spawn('general-purpose', 'core', { workflow: { runId: 'wf_1', agentIndex } }))
    expect(of('spawn')).toHaveLength(3)
  })
})

describe('members', () => {
  const check = ($: Engine, more: object) => $.tool.check({ tool: 'Bash', input: { command: 'x' }, ...more })

  test('that are read only run reading commands and no others', async ($, on) => {
    world(on, { store: { [PROJECT]: TEAM } })
    await $.session.start(START)
    const { agentId } = await $.agent.spawn(spawn('session-control:finder', 'user'))
    expect(await check($, { agentId, isReadOnly: true })).toMatchObject({ decision: 'allow' })
    expect(await check($, { agentId })).toMatchObject({ decision: 'deny' })
    // The main chat and other members are not touched.
    expect(await check($, {})).toMatchObject({ decision: 'allow' })
    const other = await $.agent.spawn(spawn('session-control:builder', 'user'))
    expect(await check($, { agentId: other.agentId })).toMatchObject({ decision: 'allow' })
  })

  for (const isListedLate of [false, true])
    test(`that are read only are held before their start has answered (${isListedLate ? 'not listed' : 'listed'})`, async ($, on) => {
      const { state } = world(on, { store: { [PROJECT]: TEAM } })
      state.isListedLate = isListedLate
      await $.session.start(START)
      const builder = await $.agent.spawn(spawn('session-control:builder', 'user'))
      const seen: unknown[] = []
      const look = async (id: string) => {
        for (const more of [
          { agentId: id },
          { agentId: id, isReadOnly: true },
          { agentId: builder.agentId },
          {},
        ])
          seen.push((await check($, more)).decision)
      }
      state.onSpawn = look
      await $.agent.spawn(spawn('session-control:finder', 'user'))
      state.onSpawn = look
      await $.agent.spawn(
        spawn('session-control:finder', 'user', { workflow: { runId: 'r1', agentIndex: 0 } }),
      )
      expect(seen).toEqual(['deny', 'allow', 'allow', 'allow', 'deny', 'allow', 'allow', 'allow'])
    })

  test('keep what they may do as it was when they started', async ($, on) => {
    const { stored } = world(on, { store: { [PROJECT]: TEAM } })
    await $.session.start(START)
    const finder = await $.agent.spawn(spawn('session-control:finder', 'user'))
    const builder = await $.agent.spawn(spawn('session-control:builder', 'user'))
    const plan = { ...TEAM.plan, 'role.finder.tools': 'all', 'role.builder.tools': 'read' }
    stored.set(PROJECT, { plan, at: NOW })
    await $.prompt.submit(PROMPT)
    expect(await check($, { agentId: finder.agentId })).toMatchObject({ decision: 'deny' })
    expect(await check($, { agentId: builder.agentId })).toMatchObject({ decision: 'allow' })
  })

  test('of a workflow are held to reading too when their role is', async ($, on) => {
    world(on, { store: { [PROJECT]: TEAM } })
    await $.session.start(START)
    const workflow = { runId: 'wf_1', agentIndex: 1 }
    const { agentId } = await $.agent.spawn(spawn('session-control:finder', 'user', { workflow }))
    expect(await check($, { agentId })).toMatchObject({ decision: 'deny' })
  })
})

describe('who this chat is', () => {
  const CLEARING = { sessionId: 's-old', at: NOW }

  test('a run started by a command of a chat is not that chat', async ($, on) => {
    const { told, stored } = world(on, {
      store: { 'clearing:local_here': CLEARING, [CHAT]: { plan: { note: 'Only here.' }, at: NOW } },
      env: { CLAUDE_CODE_CHILD_SESSION: '1' },
    })
    await $.session.start(START)
    await $.prompt.submit(PROMPT)
    await $.agent.spawn(spawn('Explore', 'core'))
    expect(told()).toEqual([])
    expect(stored.get('clearing:local_here')).toEqual(CLEARING)
    expect([...stored.keys()].filter(key => key.startsWith('record:'))).toEqual([])
  })

  test("a clear in a terminal takes the chat's own settings along and starts the counts over", async ($, on) => {
    const { told, state, stored } = world(on, {
      store: { 'chat:s-here': { plan: { note: 'Only here.' }, at: NOW } },
      env: { CLAUDE_CODE_HOST_SESSION_ID: '' },
    })
    await $.session.start(START)
    await $.prompt.submit(PROMPT)
    await $.agent.spawn(spawn('Explore', 'core'))
    expect(told()).toHaveLength(1)
    await $.session.end({ reason: 'clear', sessionId: 's-here', resume: { id: 's-here' } })
    state.sessionId = 's-new'
    await $.prompt.submit(PROMPT)
    expect(told()).toHaveLength(2)
    expect(told()[1]).toContain('Only here.')
    expect(stored.get('chat:s-new')).toMatchObject({ plan: { note: 'Only here.' } })
    await $.agent.spawn(spawn('Explore', 'core'))
    expect(stored.get('record:s-new')).toMatchObject({ stats: { starts: 1 } })
  })

  test('two clears in a row still take the settings along', async ($, on) => {
    const { state, stored } = world(on, {
      store: { 'chat:s-here': { plan: { note: 'Only here.' }, at: NOW } },
      env: { CLAUDE_CODE_HOST_SESSION_ID: '' },
    })
    await $.session.start(START)
    await $.prompt.submit(PROMPT)
    await $.session.end({ reason: 'clear', sessionId: 's-here', resume: { id: 's-here' } })
    await $.session.end({ reason: 'clear', sessionId: 's-two', resume: { id: 's-two' } })
    state.sessionId = 's-three'
    await $.prompt.submit(PROMPT)
    expect(stored.get('chat:s-three')).toMatchObject({ plan: { note: 'Only here.' } })
  })

  test('a clear and then an earlier conversation, with no word between, keeps that one whole', async ($, on) => {
    const { told, state, stored } = world(on, {
      store: { [PROJECT]: TEAM, 'chat:s-here': { plan: { note: 'Only here.' }, at: NOW } },
      env: { CLAUDE_CODE_HOST_SESSION_ID: '' },
    })
    await $.session.start(START)
    await $.prompt.submit(PROMPT)
    await $.agent.spawn(spawn('Explore', 'core'))
    await $.session.end({ reason: 'clear', sessionId: 's-here', resume: { id: 's-here' } })
    await $.session.end({ reason: 'resume', sessionId: 's-two', resume: { id: 's-two' } })
    state.sessionId = 's-earlier'
    await $.prompt.submit(PROMPT)
    await $.agent.spawn(spawn('session-control:builder', 'user'))
    expect(stored.get('record:s-earlier')).toMatchObject({ stats: { starts: 2 } })
    expect(stored.get('chat:s-earlier')).toBe(undefined)
    expect(told().filter(text => text.includes('Only here.'))).toHaveLength(1)
  })

  test('opening an earlier conversation keeps what Claude Code brought back with it', async ($, on) => {
    const { told, state, stored } = world(on, {
      store: { [PROJECT]: TEAM },
      env: { CLAUDE_CODE_HOST_SESSION_ID: '' },
    })
    await $.session.start(START)
    await $.prompt.submit(PROMPT)
    await $.agent.spawn(spawn('Explore', 'core'))
    await $.session.end({ reason: 'resume', sessionId: 's-here', resume: { id: 's-here' } })
    state.sessionId = 's-earlier'
    await $.prompt.submit(PROMPT)
    expect(told()).toHaveLength(1)
    await $.agent.spawn(spawn('session-control:builder', 'user'))
    expect(stored.get('record:s-earlier')).toMatchObject({ stats: { starts: 2 } })
  })

  test("records of long gone chats are cleared out, a used chat's own settings and projects stay", async ($, on) => {
    const old = NOW - 61 * 24 * 60 * 60 * 1000
    const { stored, clock } = world(on, {
      store: {
        'record:gone': { at: old },
        'chat:gone': { plan: { note: 'x' }, at: old },
        'chat:used': { plan: { note: 'x' }, at: old },
        'record:used': { at: NOW },
        'project:/work/old': { plan: { note: 'x' }, at: old },
      },
    })
    await $.session.start(START)
    await clock.advance(31_000)
    const left = [...stored.keys()].filter(key => !key.includes('local_here'))
    expect(left.sort()).toEqual(['chat:used', 'project:/work/old', 'record:used'])
  })
})

test('the chat is asked once to record and clear when its context passes the limit', async ($, on) => {
  const { told } = world(on, { store: { [PROJECT]: { plan: { 'limit.room': '100k' }, at: NOW } } })
  let tokens = 90_000
  on('turn.step', async function* (_, e) {
    return {
      turnId: e.turnId,
      index: e.index,
      answer: '',
      toolUses: [],
      stopReason: 'end_turn',
      usage: {
        model: 'claude-opus-5-6',
        input_tokens: tokens,
        output_tokens: 1,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
      },
    }
  })
  await $.session.start(START)
  const step = async (index: number) => {
    const run = $.turn.step({ turnId: '1', index, model: 'claude-opus-5-6', messageCount: 1 })
    for await (const _ of run) void _
  }
  await step(0)
  expect(told()).toHaveLength(0)
  tokens = 101_000
  await step(1)
  await step(2)
  expect(told()).toHaveLength(1)
  expect(told()[0]).toContain('handoff')
  // Only after it has come down does the next crossing ask again.
  tokens = 20_000
  await step(3)
  tokens = 120_000
  await step(4)
  expect(told()).toHaveLength(2)
})
