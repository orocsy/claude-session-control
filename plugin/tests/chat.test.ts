import { describe, expect, test } from 'claude-code/testing'

import { CHAT, NOW, PROJECT, TEAM, world } from './world'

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

  test('of a member are refused where the depth is 1', async ($, on) => {
    world(on, { store: { [PROJECT]: TEAM } })
    await $.session.start(START)
    const { agentId } = await $.agent.spawn(spawn('session-control:builder', 'user'))
    const nested = await $.agent.spawn(spawn('Explore', 'core', { parentAgentId: agentId }))
    expect(nested.deny).toContain('may not start another')
  })

  test('follow a change another chat made to the project', async ($, on) => {
    world(on, { store: { [PROJECT]: { plan: { 'limit.atOnce': '1' }, at: NOW } } })
    await $.session.start(START)
    await $.agent.spawn(spawn('Explore', 'core'))
    expect((await $.agent.spawn(spawn('Explore', 'core'))).deny).toContain('allows 1')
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
  test('that are read only run reading commands and no others', async ($, on) => {
    world(on, { store: { [PROJECT]: TEAM } })
    await $.session.start(START)
    const { agentId } = await $.agent.spawn(spawn('session-control:finder', 'user'))
    const check = (more: object) => $.tool.check({ tool: 'Bash', input: { command: 'x' }, ...more })
    expect(await check({ agentId, isReadOnly: true })).toMatchObject({ decision: 'allow' })
    expect(await check({ agentId })).toMatchObject({ decision: 'deny' })
    // The main chat and other members are not touched.
    expect(await check({})).toMatchObject({ decision: 'allow' })
    const other = await $.agent.spawn(spawn('session-control:builder', 'user'))
    expect(await check({ agentId: other.agentId })).toMatchObject({ decision: 'allow' })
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
