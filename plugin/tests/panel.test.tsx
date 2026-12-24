import { describe, expect, test } from 'claude-code/testing'

import { CHAT, NOW, PANE, PROJECT, TEAM, world } from './world'

const PROMPT = { text: 'go', wait: true, origin: { kind: 'composer' } } as const
const START = { cwd: '/work/shop', surface: 'desktop', isInteractive: true } as const
const BUILDER = {
  tool_use_id: 't1',
  prompt: 'secret details of the task',
  description: 'change the form',
  subagentType: 'session-control:builder',
  provider: { plugin: 'session-control', tier: 'user' },
  parentModel: 'claude-opus-5-6',
  background: true,
  fork: false,
} as const

for (const surface of ['desktop', 'terminal', 'vscode'] as const) {
  describe(`on ${surface}`, () => {
    test('a way is turned on for the project only after the sheet is confirmed, and can be undone', async ($, on) => {
      const { told, of, stored } = world(on)
      await $.session.start({ ...START, surface })
      const ui = await $.ui.mount({ ...PANE(), surface })
      await ui.press({ key: 'tab-plan' })
      await ui.select({ key: 'scope', value: 'project' })
      await ui.press({ key: 'toggle-search' })
      expect(stored.get(PROJECT)).toBe(undefined)
      expect(told()).toEqual([])

      await ui.press({ key: 'review' })
      // Every chat of the project that runs now is named, without a look at the large view first.
      expect(await ui.find({ type: 'Text', text: /This chat, Redo page/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /Add role "Finder"/ })).toBeDefined()
      expect(
        await ui.find({ type: 'Text', text: /At most how many at once: Default \(64\) → 4/ }),
      ).toBeDefined()
      await ui.press({ key: 'go' })
      expect(stored.get(PROJECT)).toMatchObject({ plan: { 'way.search': 'on', 'limit.atOnce': '4' } })
      expect(of('register').map(role => role.name)).toEqual(['finder'])
      await $.prompt.submit(PROMPT)
      expect(told()[0]).toContain('session-control:finder')

      await ui.press({ key: 'undo' })
      expect(stored.get(PROJECT)).toMatchObject({ plan: {} })
      await $.prompt.submit(PROMPT)
      expect(told()[1]).toContain('switched off')
      await ui.unmount()
    })

    test('cancel changes nothing', async ($, on) => {
      const { stored } = world(on)
      await $.session.start({ ...START, surface })
      const ui = await $.ui.mount({ ...PANE(), surface })
      await ui.press({ key: 'tab-plan' })
      await ui.press({ key: 'toggle-review' })
      await ui.press({ key: 'review' })
      await ui.press({ key: 'cancel' })
      await ui.press({ key: 'discard' })
      expect(await ui.find({ key: 'review' })).toBe(undefined)
      expect(stored.get(CHAT)).toBe(undefined)
      await ui.unmount()
    })

    test('a member is stopped after a sheet, and the chat is told who did it', async ($, on) => {
      const { told, of } = world(on)
      await $.session.start({ ...START, surface })
      const { agentId } = await $.agent.spawn(BUILDER)
      const ui = await $.ui.mount({ ...PANE(), surface })
      await ui.press({ key: `stop-${agentId}` })
      expect(of('tool')).toEqual([])
      await ui.press({ key: 'go' })
      expect(of('tool')).toMatchObject([{ tool: 'TaskStop', input: { task_id: agentId } }])
      expect(told()[0]).toContain('The person pressed Stop')
      expect(await ui.find({ key: `stop-${agentId}` })).toBe(undefined)
      await ui.unmount()
    })

    test('a member gets a message, and only a written one', async ($, on) => {
      const { of } = world(on)
      await $.session.start({ ...START, surface })
      const { agentId } = await $.agent.spawn(BUILDER)
      const ui = await $.ui.mount({ ...PANE(), surface })
      await ui.press({ key: `more-${agentId}` })
      await ui.press({ key: `message-${agentId}` })
      await ui.press({ key: 'go' })
      expect(of('send')).toEqual([])
      await ui.input({ key: `text-${agentId}`, text: ' look at the tests first ' })
      expect(of('send')).toEqual([{ what: 'send', to: agentId, text: 'look at the tests first' }])
      await ui.unmount()
    })
  })
}

test('a member moves to another model from its next request on', async ($, on) => {
  world(on)
  const asked: string[] = []
  on('turn.step', async function* (_, e) {
    asked.push(e.model)

    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
  })
  await $.session.start(START)
  const { agentId } = await $.agent.spawn(BUILDER)
  const step = async (index: number) => {
    const run = $.turn.step({ turnId: 'm', index, model: 'claude-opus-5-6', messageCount: 1, agentId })
    for await (const _ of run) void _
  }
  await step(0)
  const ui = await $.ui.mount({ ...PANE(), surface: 'desktop' })
  await ui.press({ key: `more-${agentId}` })
  await ui.press({ key: `model-${agentId}` })
  await ui.press({ key: 'to-haiku' })
  await step(1)
  expect(asked).toEqual(['claude-opus-5-6', 'haiku'])
  await ui.unmount()
})

test('what was typed for one member never goes to another, and is kept when it could not be sent', async ($, on) => {
  const { of, state } = world(on)
  await $.session.start(START)
  const first = (await $.agent.spawn(BUILDER)).agentId
  const second = (await $.agent.spawn(BUILDER)).agentId
  const ui = await $.ui.mount({ ...PANE(), surface: 'desktop' })
  await ui.press({ key: `more-${first}` })
  await ui.press({ key: `message-${first}` })
  state.sendFailure = 'busy'
  await ui.input({ key: `text-${first}`, text: 'for the first' })
  expect(await ui.find({ key: `text-${first}` })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /That did not work: busy/ })).toBeDefined()
  state.sendFailure = undefined
  await ui.press({ key: 'cancel' })
  await ui.press({ key: `more-${second}` })
  await ui.press({ key: `message-${second}` })
  await ui.press({ key: 'go' })
  expect(of('send')).toEqual([])
  await ui.press({ key: 'cancel' })
  await ui.press({ key: `more-${first}` })
  await ui.press({ key: `message-${first}` })
  state.sendFailure = 'busy'
  await ui.input({ key: `text-${first}`, text: 'for the first' })
  state.sendFailure = undefined
  await ui.press({ key: 'go' })
  expect(of('send')).toEqual([{ what: 'send', to: first, text: 'for the first' }])
  await ui.unmount()
})

test('stopping a member that has ended by itself says so and tells the chat nothing', async ($, on) => {
  const { told, of, agents } = world(on)
  await $.session.start(START)
  const { agentId } = await $.agent.spawn(BUILDER)
  const ui = await $.ui.mount({ ...PANE(), surface: 'desktop' })
  await ui.press({ key: `stop-${agentId}` })
  const [one] = agents
  if (one !== undefined) one.status = 'completed'
  await ui.press({ key: 'go' })
  expect(of('tool')).toEqual([])
  expect(told()).toEqual([])
  expect(await ui.find({ type: 'Text', text: /has already ended/ })).toBeDefined()
  await ui.unmount()
})

test('changes that could not be stored stay open, and applying twice at once counts once', async ($, on) => {
  const { state, stored } = world(on, { store: { [PROJECT]: TEAM } })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...PANE(), surface: 'desktop' })
  await ui.press({ key: 'tab-plan' })
  await ui.select({ key: 'limit.atOnce', value: '1' })
  await ui.press({ key: 'review' })
  state.isStoreFull = true
  await ui.press({ key: 'go' })
  expect(await ui.find({ type: 'Text', text: /That did not work/ })).toBeDefined()
  state.isStoreFull = false
  await ui.press({ key: 'review' })
  await Promise.allSettled([ui.press({ key: 'go' }), ui.press({ key: 'go' })])
  expect(stored.get(CHAT)).toMatchObject({ plan: { 'limit.atOnce': '1' } })
  await ui.press({ key: 'undo' })
  expect(stored.get(CHAT)).toMatchObject({ plan: {} })
  expect((stored.get(CHAT) as { plan: object }).plan).toEqual({})
  await ui.unmount()
})

test('a half written role is still in its fields after a look at another screen', async ($, on) => {
  world(on)
  await $.session.start(START)
  const ui = await $.ui.mount({ ...PANE(), surface: 'desktop' })
  await ui.press({ key: 'tab-plan' })
  await ui.input({ key: 'new-name-0', text: 'QA', kind: 'change' })
  await ui.press({ key: 'tab-now' })
  await ui.press({ key: 'tab-plan' })
  expect((await ui.find({ key: 'new-name-0' }))?.props.value).toBe('QA')
  await ui.press({ key: 'add-role' })
  expect((await ui.find({ key: 'new-name-1' }))?.props.value).toBe('')
  await ui.unmount()
})

test("a project's first change brings the first limits, whichever it is, and they can be left out", async ($, on) => {
  const { stored } = world(on)
  await $.session.start(START)
  const ui = await $.ui.mount({ ...PANE(), surface: 'desktop' })
  await ui.press({ key: 'tab-plan' })
  await ui.select({ key: 'scope', value: 'project' })
  await ui.select({ key: 'role._others.model', value: 'haiku' })
  await ui.select({ key: 'limit.depth', value: 'follow' })
  await ui.press({ key: 'toggle-review' })
  await ui.press({ key: 'review' })
  expect(await ui.find({ type: 'Text', text: /At most how many at once: Default \(64\) → 4/ })).toBeDefined()
  await ui.press({ key: 'go' })
  const { plan } = stored.get(PROJECT) as { plan: Record<string, string> }
  expect(plan).toMatchObject({ 'role._others.model': 'haiku', 'limit.atOnce': '4', 'way.review': 'on' })
  expect('limit.depth' in plan).toBe(false)
  await ui.unmount()
})

test('undo leaves alone what another chat changed since', async ($, on) => {
  const { stored } = world(on, { store: { [PROJECT]: TEAM } })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...PANE(), surface: 'desktop' })
  await ui.press({ key: 'tab-plan' })
  await ui.select({ key: 'scope', value: 'project' })
  await ui.select({ key: 'role.builder.model', value: 'opus' })
  await ui.select({ key: 'limit.atOnce', value: '8' })
  // Leaving the scope would lose what is not applied yet, so it cannot be left.
  expect(await ui.find({ key: 'scope' })).toBe(undefined)
  expect(await ui.find({ type: 'Text', text: /Apply or discard/ })).toBeDefined()
  await ui.press({ key: 'review' })
  await ui.press({ key: 'go' })
  expect(stored.get(PROJECT)).toMatchObject({ plan: { 'role.builder.model': 'opus', 'limit.atOnce': '8' } })
  stored.set(PROJECT, { plan: { ...TEAM.plan, 'role.builder.model': 'haiku', 'limit.atOnce': '8' }, at: NOW })
  await ui.press({ key: 'undo' })
  expect(stored.get(PROJECT)).toMatchObject({ plan: { 'role.builder.model': 'haiku', 'limit.atOnce': '2' } })
  expect(await ui.find({ type: 'Text', text: /another chat changed since/ })).toBeDefined()
  await ui.unmount()
})

test('roles are added, given a model and removed', async ($, on) => {
  const { stored } = world(on, { store: { [PROJECT]: TEAM } })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...PANE(), surface: 'desktop' })
  await ui.press({ key: 'tab-plan' })
  await ui.select({ key: 'scope', value: 'project' })
  await ui.select({ key: 'template', value: 'tester' })
  await ui.input({ key: 'new-name-0', text: 'QA' })
  await ui.select({ key: 'role.qa.model', value: 'opus' })
  await ui.press({ key: 'remove-reviewer' })
  await ui.press({ key: 'review' })
  await ui.press({ key: 'go' })
  const kept = stored.get(PROJECT) as { plan: Record<string, string> }
  expect(kept.plan).toMatchObject({ 'role.qa.name': 'QA', 'role.qa.model': 'opus', 'role.qa.tools': 'run' })
  expect(
    Object.keys(kept.plan).filter(key => key.startsWith('role.reviewer') || key === 'way.review'),
  ).toEqual([])
  await ui.unmount()
})

test('a review counts only for the edits it could see', async ($, on) => {
  const { of } = world(on, { store: { [PROJECT]: TEAM } })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...PANE(), surface: 'desktop' })
  const line = async () => (await ui.find({ type: 'Text', text: /Turns that changed files/ }))?.text
  const edit = () =>
    $.tool.call({ tool: 'Edit', file_path: '/work/shop/a.ts', old_string: 'a', new_string: 'b' })
  const review = async (during: () => Promise<unknown>) => {
    const { agentId = '' } = await $.agent.spawn({ ...BUILDER, subagentType: 'session-control:reviewer' })
    await $.turn.start({ turnId: agentId, text: 'check', agentId })
    await during()
    await $.agent.report({
      agentId,
      subagentType: 'session-control:reviewer',
      provider: BUILDER.provider,
      status: 'completed',
      text: 'ok',
    })
  }
  await $.turn.start({ turnId: '1', text: 'go' })
  await edit()
  await edit()
  expect(await line()).toContain('files: 1; reviewed afterwards: 0')
  await ui.press({ key: 'open-remind' })
  await ui.press({ key: 'go' })
  expect(String(of('prompt')[0]?.text)).toContain('session-control:reviewer')
  await review(edit)
  expect(await line()).toContain('files: 1; reviewed afterwards: 0')
  await review(async () => undefined)
  expect(await line()).toContain('files: 1; reviewed afterwards: 1')
  expect(await ui.find({ key: 'open-remind' })).toBe(undefined)
  await ui.unmount()
})

test('a review counts also when the reviewer begins before its start has answered', async ($, on) => {
  const { state } = world(on, { store: { [PROJECT]: TEAM } })
  await $.session.start(START)
  await $.turn.start({ turnId: '1', text: 'go' })
  await $.tool.call({ tool: 'Edit', file_path: '/work/shop/a.ts', old_string: 'a', new_string: 'b' })
  state.onSpawn = id => $.turn.start({ turnId: id, text: '', agentId: id })
  const type = 'session-control:reviewer'
  const { agentId = '' } = await $.agent.spawn({ ...BUILDER, subagentType: type })
  await $.agent.report({
    agentId,
    subagentType: type,
    provider: BUILDER.provider,
    status: 'completed',
    text: 'ok',
  })
  const ui = await $.ui.mount({ ...PANE(), surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /files: 1; reviewed afterwards: 1/ })).toBeDefined()
  await ui.unmount()
})

test('the main chat is compacted and cleared only through its own ways', async ($, on) => {
  const { of, state } = world(on)
  await $.session.start(START)
  const ui = await $.ui.mount({ ...PANE(), surface: 'desktop' })
  await ui.press({ key: 'open-compact' })
  await ui.press({ key: 'go' })
  expect(of('command')).toEqual([{ what: 'command', command: 'compact' }])
  await ui.press({ key: 'open-clear' })
  await ui.press({ key: 'go' })
  expect(String(of('prompt')[0]?.text)).toContain('handoff')
  // Changing the main model is left to the app: the sheet has no button for it.
  await ui.press({ key: 'open-mainModel' })
  expect(await ui.find({ key: 'go' })).toBe(undefined)
  await ui.press({ key: 'cancel' })
  // A draft in the message box is never replaced.
  await ui.press({ key: 'extra' })
  await ui.press({ key: 'fill-/model' })
  expect(state.box).toBe('/model')
  state.box = 'my draft'
  await ui.press({ key: 'fill-/clear' })
  expect(state.box).toBe('my draft')
  // Also where the box looks empty because the plugin cannot see into it.
  state.isBoxHidden = true
  await ui.press({ key: 'fill-/clear' })
  expect(state.box).toContain('my draft')
  await ui.unmount()
})

test('after the clear the new conversation is pointed to the handoff', async ($, on) => {
  const { state, told } = world(on)
  await $.session.start(START)
  const ui = await $.ui.mount({ ...PANE(), surface: 'desktop' })
  await ui.press({ key: 'open-clear' })
  await ui.press({ key: 'go' })
  await $.turn.start({ turnId: '1', text: 'record' })
  expect(told()).toEqual([])
  state.sessionId = 's-new'
  await $.turn.start({ turnId: '2', text: 'hello' })
  await $.turn.start({ turnId: '3', text: 'more' })
  expect(told()).toHaveLength(1)
  expect(told()[0]).toContain('read the handoff file first')
  await ui.unmount()
})

describe('the large view', () => {
  const OTHER = {
    project: '/work/shop',
    projectName: 'shop',
    title: 'Redo page',
    sessionId: 's-two',
    at: NOW,
    lead: { model: 'claude-sonnet-5-6', effort: 'low', tokens: 36_000 },
    members: [
      {
        id: 'b1',
        type: 'Explore',
        role: null,
        status: 'running',
        model: 'claude-haiku-5-5',
        effort: '',
        tokens: 6000,
        startedAt: 1,
        depth: 1,
      },
    ],
    stats: {
      starts: 1,
      noRole: 1,
      changed: 0,
      refused: 0,
      workflows: 0,
      rounds: 0,
      reviewed: 0,
      edits: 0,
      isDirty: false,
      isTurnCounted: false,
    },
    log: [],
  }

  test("lists the project's chats, shows another one, and gives no way to act on its members", async ($, on) => {
    const { of, stored } = world(on, { store: { 'record:local_two': OTHER } })
    await $.session.start(START)
    const dock = await $.ui.mount({ ...PANE(), surface: 'desktop' })
    await dock.press({ key: 'open-all' })
    expect(of('open')).toEqual([{ what: 'open', placement: 'full' }])
    await dock.unmount()

    const ui = await $.ui.mount({ ...PANE('full'), surface: 'desktop' })
    await ui.press({ key: 'chat-local_two' })
    expect(await ui.find({ type: 'Text', text: /shop › Redo page/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Explore/ })).toBeDefined()
    expect(await ui.find({ key: 'stop-b1' })).toBe(undefined)
    expect(await ui.find({ key: 'open-compact' })).toBe(undefined)
    await ui.press({ key: 'beside' })
    expect(of('tool')).toMatchObject([{ input: { session_id: 'local_two', target: 'split' } }])

    // Its own exception is stored under its name, not under this chat's.
    await ui.press({ key: 'tab-plan' })
    await ui.select({ key: 'limit.atOnce', value: '1' })
    await ui.press({ key: 'review' })
    await ui.press({ key: 'go' })
    expect(stored.get('chat:local_two')).toMatchObject({ plan: { 'limit.atOnce': '1' } })
    expect(stored.get(CHAT)).toBe(undefined)
    await ui.unmount()
  })

  for (const isStoreFull of [false, true])
    test(`changes stay with the chat they were confirmed for (${isStoreFull ? 'not saved' : 'saved'})`, async ($, on) => {
      let meanwhile: (() => Promise<unknown>) | undefined
      // The moment the changes are taken to be saved, this chat is opened again.
      on('state.set', async (_, e, next) => {
        const done = await next(e)
        const go = meanwhile
        if (e.key !== 'pending' || go === undefined) return done
        meanwhile = undefined
        await go()

        return done
      })
      const { stored, state } = world(on, { store: { 'record:local_two': OTHER, [PROJECT]: TEAM } })
      await $.session.start(START)
      const dock = await $.ui.mount({ ...PANE(), surface: 'desktop' })
      await dock.press({ key: 'open-all' })
      await dock.unmount()
      const ui = await $.ui.mount({ ...PANE('full'), surface: 'desktop' })
      await ui.press({ key: 'chat-local_two' })
      await ui.press({ key: 'tab-plan' })
      await ui.select({ key: 'limit.atOnce', value: '1' })
      await ui.press({ key: 'review' })
      state.isStoreFull = isStoreFull
      meanwhile = () => ui.press({ key: 'chat-local_here' })
      await ui.press({ key: 'go' })
      expect(meanwhile).toBe(undefined)
      expect(await ui.find({ type: 'Text', text: /shop › Fix checkout/ })).toBeDefined()
      expect(stored.get(CHAT)).toBe(undefined)
      if (!isStoreFull) expect(stored.get('chat:local_two')).toMatchObject({ plan: { 'limit.atOnce': '1' } })
      // Nothing meant for the other chat is left open here.
      expect(await ui.find({ key: 'review' })).toBe(undefined)
      await ui.unmount()
    })

  test('goes back to this chat, with its own values, when the other one is gone', async ($, on) => {
    const { files, stored } = world(on, {
      store: { 'chat:local_two': { plan: { 'way.review': 'on' }, at: NOW } },
    })
    await $.session.start(START)
    const ui = await $.ui.mount({ ...PANE('full'), surface: 'desktop' })
    await ui.press({ key: 'refresh' })
    await ui.press({ key: 'chat-local_two' })
    delete files['/home/p/.claude/sessions/2.json']
    await ui.press({ key: 'refresh' })
    expect(await ui.find({ type: 'Text', text: /shop › Fix checkout/ })).toBeDefined()
    await ui.press({ key: 'tab-plan' })
    await ui.press({ key: 'toggle-review' })
    await ui.press({ key: 'review' })
    await ui.press({ key: 'go' })
    expect(stored.get(CHAT)).toMatchObject({ plan: { 'way.review': 'on' } })
    await ui.unmount()
  })

  test('what a chat leaves for the others holds no task text', async ($, on) => {
    const { stored } = world(on)
    await $.session.start(START)
    await $.agent.spawn(BUILDER)
    const text = JSON.stringify(stored.get('record:local_here'))
    expect(text).toContain('session-control:builder')
    expect(text).not.toContain('change the form')
    expect(text).not.toContain('secret details')
  })
})

test('the language is kept, and switching it does not repeat the words to the chat', async ($, on) => {
  const { told, stored } = world(on, { store: { [PROJECT]: TEAM } })
  await $.session.start(START)
  await $.turn.start({ turnId: '1', text: 'go' })
  const ui = await $.ui.mount({ ...PANE(), surface: 'desktop' })
  await ui.press({ key: 'lang' })
  expect(await ui.find({ type: 'Text', text: /团队（子代理）/ })).toBeDefined()
  expect(stored.get('lang')).toBe('zh')
  await $.turn.start({ turnId: '2', text: 'go' })
  expect(told()).toHaveLength(1)
  await ui.unmount()
})
