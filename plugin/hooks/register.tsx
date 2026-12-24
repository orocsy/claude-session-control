import type { AgentSpawnResult, EngineInterface, Register } from 'claude-code'

import type { Member } from '../types'
import type { Lang } from './words'
import type { Layers } from './plan'
import {
  PANE,
  failures,
  identify,
  isLive,
  keepMember,
  leaveRecord,
  memberName,
  note,
  noteEnd,
  openPane,
  pickUp,
  quietly,
  reconcile,
  refreshLayers,
  tell,
  watchRoom,
  wordsNow,
} from './act'
import { prune } from './data'
import type { Verdict } from './guard'
import { keepOwn, readUsage } from './meter'
import { MINUTE } from './usage'
import { PREFIX, judge } from './guard'
import { drawBand, drawPane } from './pane'
import { inForce, isEmpty } from './plan'
import { syncRoles } from './roles'
import {
  getLang,
  getMe,
  getMembers,
  getReaders,
  getStats,
  getSwaps,
  setLang,
  setLead,
  setMembers,
  setReaders,
  setStats,
  setTold,
} from './state'
import { listing, modelName, say } from './words'

const isZh = (value: unknown): boolean =>
  typeof value === 'string' && /^(zh|chinese|中文|简体|繁體)/i.test(value.trim())

/** What the person picked in the panel, else Claude Code's own language setting, else the system's. */
const pickLang = async ($: EngineInterface): Promise<Lang> => {
  const own = await $.store.get('lang')
  if (own === 'zh' || own === 'en') return own
  const settings: unknown = await $.settings.read({ key: 'language' })
  if (typeof settings === 'string' && settings !== '') return isZh(settings) ? 'zh' : 'en'

  return isZh(await $.env.get('LANG')) ? 'zh' : 'en'
}

const FAILED =
  'Session control could not check this start, so it was refused. Try once more. If it keeps failing, tell the person: turning the session-control plugin off lets sub-agents start again.'

// The last strategy that was read. One bad read does not lose it.
let last: Layers | null = null

const layersNow = async ($: EngineInterface): Promise<Layers> => {
  try {
    last = await refreshLayers($)
  } catch (error) {
    if (last === null) throw error
  }

  return last
}

// The strategy the roles were last registered from.
let settled = ''

const settle = async ($: EngineInterface): Promise<void> => {
  // Who this chat is changes with a clear or a resume; its title and agent files
  // are looked up after each turn, not while a prompt waits.
  if ((await getMe($))?.sessionId !== (await $.session.id())) await identify($)
  const me = await getMe($)
  const layers = await layersNow($)
  await syncRoles($, await getLang($), layers, me?.files ?? [])
  settled = JSON.stringify(layers)
}

const prepare = async ($: EngineInterface): Promise<void> => {
  await settle($)
  await pickUp($)
  await tell($)
}

// How often an open chat looks for a change another chat made to its project.
const WATCH = 15_000
// Old records are cleared out once the chat is up, not while it starts.
const PRUNE = 30_000

const keepUp = async ($: EngineInterface): Promise<void> => {
  if (JSON.stringify(await layersNow($)) !== settled) await settle($)
}

/** A start let through: its member's id once Claude Code gave one, null when it was refused after all. */
type Flight = { type: string; id: string | null | undefined; depth: number }
type Places = { flights: Set<Flight>; known: Set<string> }

/** How many run now, with the starts that are on their way and may or may not be listed yet. */
const countRunning = (
  places: Places,
  early: readonly Flight[],
  running: readonly { id: string; type: string }[],
): number => {
  // Those on their way before the list was asked for, and those let through since.
  const flights = [...new Set([...early, ...places.flights])]
  // With nothing on its way, whatever is listed was let through before.
  if (flights.length === 0) for (const one of running) places.known.add(one.id)
  const listed = new Set(running.map(one => one.id))
  const late = flights.filter(one => typeof one.id === 'string' && !listed.has(one.id)).length
  const open = flights.filter(one => one.id === undefined).map(one => one.type)
  const unseen = running.filter(one => !places.known.has(one.id)).map(one => one.type)
  const pairs = [...new Set([...open, ...unseen])].map(type =>
    Math.max(open.filter(one => one === type).length, unseen.filter(one => one === type).length),
  )

  return running.length - unseen.length + late + pairs.reduce((sum, one) => sum + one, 0)
}

/**
 * How deep a member is: 1 when the main chat started it. It may start one of its
 * own before its own start has answered, or be too old for the panel's list, so
 * its parents on Claude Code's list are followed too.
 */
const depthOf = (
  id: string,
  kept: readonly Member[],
  list: readonly { id: string; parentId?: string }[],
  flights: readonly Flight[],
): number => {
  const seen = new Set<string>()
  let at = id
  while (!seen.has(at)) {
    const known = [...kept, ...flights].find(one => one.id === at)
    if (known !== undefined) return known.depth + seen.size
    const parent = list.find(one => one.id === at)
    if (parent === undefined) break
    seen.add(at)
    if (parent.parentId === undefined) return seen.size
    at = parent.parentId
  }
  // Not seen anywhere yet: it is one of those on their way, at worst the deepest.
  const open = flights.filter(one => one.id === undefined).map(one => one.depth)

  return Math.max(1, ...open) + seen.size
}

/** Members held to reading while they start: `coming` have no id yet, `held` got one. */
type Readers = { coming: Set<{ type: string }>; held: Set<string> }

/** A member can run a command before its start has answered and its id is stored. */
const isReader = async (
  $: EngineInterface,
  id: string,
  readers: Readers,
  places: Places,
): Promise<boolean> => {
  const coming = [...readers.coming].map(one => one.type)
  if (readers.held.has(id) || (await getReaders($)).includes(id)) return true
  if (coming.length === 0) return false
  const isKept = (await getMembers($)).some(one => one.id === id)
  const listed = (await $.agent.list()).find(one => one.id === id)
  // Its start may have answered while this looked.
  if (readers.held.has(id)) return true
  if (isKept || places.known.has(id)) return false

  // One that is not even listed cannot be told from the reader that starts now.
  return listed === undefined || coming.includes(listed.type)
}

const isReadRole = (layers: Layers, type: string): boolean =>
  type.startsWith(PREFIX) && inForce(layers, `role.${type.slice(PREFIX.length)}.tools`) === 'read'

const holdReader = async ($: EngineInterface, id: string): Promise<void> => {
  await setReaders($, now => [id, ...now.filter(one => one !== id)].slice(0, 500))
}

export const register: Register = on => {
  const places: Places = { flights: new Set(), known: new Set() }
  // Starts are decided one after another, so several in one message cannot all
  // take the same free place.
  let gate: Promise<void> | null = null
  const runs = new Set<string>()
  const readers: Readers = { coming: new Set(), held: new Set() }
  /** Runs a start, and holds its member to reading from the first moment on. */
  const asReader = async (
    type: string,
    start: () => Promise<AgentSpawnResult>,
  ): Promise<AgentSpawnResult> => {
    const one = { type }
    readers.coming.add(one)
    try {
      const started = await start()
      if (started.agentId !== undefined) readers.held.add(started.agentId)

      return started
    } finally {
      readers.coming.delete(one)
    }
  }
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'control',
      description: 'Session control: this chat, its sub-agents and the team strategy',
      argumentHint: '[all]',
    })
    await $.command.register({
      name: 'strategy',
      description: 'Session control: the team strategy in force for this chat, as text',
    })
    await quietly(async () => {
      const lang = await pickLang($)
      await setLang($, () => lang)
    })
    await quietly(() => settle($))
    await quietly(() => reconcile($))
    $.clock.after(PRUNE, () => quietly(() => prune($)))
    $.clock.every(WATCH, () => quietly(() => keepUp($)))
    $.clock.every(WATCH, () => quietly(() => readUsage($)))

    return next(e)
  })

  on('command.run', { command: 'control' }, async ($, e) => {
    const lang = await getLang($)
    const isPlaced = await openPane($, e.args.trim() === 'all')

    return { text: isPlaced ? say(lang, 'title') : `${say(lang, 'title')}: /strategy` }
  })

  on('command.run', { command: 'strategy' }, async $ => {
    const lang = await getLang($)
    const { concurrent, depth } = await $.agent.limits()
    const text = listing(lang, await layersNow($), { atOnce: concurrent, depth }, await wordsNow($))
    const trouble = failures.slice(-3)

    return { text: trouble.length === 0 ? text : `${text}\n\n${say(lang, 'tFailed', trouble.join('; '))}` }
  })

  // ---- starts: what is enforced ----------------------------------------

  on('agent.spawn', async ($, e, next) => {
    // A workflow runs its members by its own script: shown, not steered.
    if (e.workflow !== undefined) {
      const { runId } = e.workflow
      if (!runs.has(runId)) {
        runs.add(runId)
        await quietly(async () => {
          await setStats($, now => ({ ...now, workflows: now.workflows + 1 }))
          await note($, 'eWorkflow')
        })
      }

      if (!isReadRole(await layersNow($), e.subagentType)) return next(e)
      const run = await asReader(e.subagentType, () => next(e))
      if (run.agentId !== undefined) await holdReader($, run.agentId)

      return run
    }

    const flight: Flight = { type: e.subagentType, id: e.resume?.agentId, depth: 1 }
    const before = gate
    let release = (): void => {}
    const mine = new Promise<void>(resolve => {
      release = resolve
    })
    gate = mine
    let layers: Layers
    let kept: Member[]
    let count: number
    let verdict: Verdict
    try {
      // A decision that never ends must not hold up every start after it.
      if (before !== null) await Promise.race([before, $.clock.sleep(5_000)])
      layers = await layersNow($)
      kept = await getMembers($)
      const early = [...places.flights]
      const list = await $.agent.list()
      // From here to the place taken nothing waits, so no other start comes between.
      if (e.parentAgentId !== undefined)
        flight.depth = depthOf(e.parentAgentId, kept, list, [...early, ...places.flights]) + 1
      count = countRunning(
        places,
        early,
        list.filter(one => isLive(one.status) && one.id !== e.resume?.agentId),
      )
      verdict = judge(
        layers,
        {
          type: e.subagentType,
          tier: e.provider.tier,
          asked: e.model,
          parentModel: e.parentModel,
          isFork: e.fork,
          isResume: e.resume !== undefined,
          depth: flight.depth,
        },
        count,
      )
      if (verdict.deny === undefined) places.flights.add(flight)
    } finally {
      release()
      if (gate === mine) gate = null
    }
    if (verdict.deny !== undefined) {
      await quietly(async () => {
        await setStats($, now => ({ ...now, refused: now.refused + 1 }))
        if (verdict.why === 'atOnce') await note($, 'eAtOnce', String(count), verdict.limit)
        else if (verdict.why === 'depth') await note($, 'eDepth', verdict.limit)
        else await note($, 'eRefused')
      })

      return { deny: verdict.deny }
    }

    const land = (id: string | null): void => {
      flight.id = id
      if (id !== null) places.known.add(id)
      places.flights.delete(flight)
    }
    const { model: own } = verdict
    const start = () => next(own === '' ? e : { ...e, model: own })
    // A member that is woken again keeps what it started with.
    const isKnown = e.resume !== undefined && kept.some(one => one.id === e.resume?.agentId)
    const isRead = !isKnown && isReadRole(layers, e.subagentType)
    const started = await (isRead ? asReader(e.subagentType, start) : start()).then(
      one => {
        land(one.deny === undefined ? (one.agentId ?? null) : null)

        return one
      },
      (error: unknown) => {
        land(null)
        throw error
      },
    )
    if (started.deny !== undefined || started.agentId === undefined) return started
    const { agentId, model } = started
    if (isRead) await holdReader($, agentId)
    await quietly(async () => {
      const lang = await getLang($)
      const old = kept.find(one => one.id === agentId)
      const effort = (await $.agent.list()).find(one => one.id === agentId)?.effort
      const member = {
        id: agentId,
        type: e.subagentType,
        role: verdict.role,
        label: old?.label ?? e.description,
        status: 'running' as const,
        model,
        effort: String(effort ?? old?.effort ?? ''),
        tokens: old?.tokens ?? 0,
        startedAt: await $.clock.now(),
        depth: old?.depth ?? flight.depth,
      }
      await keepMember($, member)
      if (e.resume !== undefined) return
      await setStats($, now => ({
        ...now,
        starts: now.starts + 1,
        noRole: now.noRole + Number(verdict.isNoRole),
        changed: now.changed + Number(verdict.isChanged),
      }))
      const name = memberName(lang, layers, member)
      if (verdict.isChanged)
        await note($, 'eChanged', name, modelName(e.model ?? e.parentModel), modelName(model))
      else await note($, 'eStart', name, modelName(model))
      if (verdict.isNoRole && !isEmpty(layers)) await note($, 'eNoRole')
      await leaveRecord($)
    })

    return started
  }).catch((_, e, next) => (next.called || e.workflow !== undefined ? next(e) : { deny: FAILED }))

  // A read-only role may run the commands Claude Code itself holds to be reads.
  on('tool.check', { tool: 'Bash' }, async ($, e, next) => {
    if (e.agentId === undefined || e.isReadOnly === true) return next(e)
    // As it was when the member started: a change to the role is for the next one.
    if (!(await isReader($, e.agentId, readers, places))) return next(e)

    return {
      decision: 'deny',
      reason:
        'Session control: this role is read only, and this command may change something. Use a command that only reads, or report what is needed.',
    }
  }).catch((_, e, next) =>
    e.agentId === undefined
      ? next(e)
      : {
          decision: 'deny',
          reason: 'Session control could not check this command for a sub-agent, so it was refused.',
        },
  )

  // ---- members while they run ------------------------------------------

  on('turn.step', async function* ($, e, next) {
    const model = e.agentId === undefined ? undefined : (await getSwaps($))[e.agentId]
    const result = yield* next(model === undefined ? e : { ...e, model })
    const { usage } = result
    const tokens =
      usage === undefined || usage === null
        ? 0
        : usage.input_tokens + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0)
    await quietly(async () => {
      if (e.agentId === undefined) {
        const effort = String(e.effort ?? '')
        await setLead($, now => ({ model: usage?.model ?? e.model, effort, tokens: tokens || now.tokens }))
        if (tokens > 0) await watchRoom($, tokens)
        // Mid-turn, a change made in the panel or a compaction reaches the chat here.
        if (result.toolUses.length > 0) await tell($)
      } else if (tokens > 0) {
        await setMembers($, list =>
          list.map(one =>
            one.id === e.agentId ? { ...one, tokens, model: usage?.model ?? one.model } : one,
          ),
        )
      }
    })

    return result
  })

  on('session.measure', async ($, e, next) => {
    await quietly(() => keepOwn($, e.rateLimits, e.changed.includes('rateLimits')))

    return next(e)
  })

  on('agent.report', async ($, e, next) => {
    await quietly(async () => {
      const status = e.status === 'completed' ? 'done' : e.status
      const list = await setMembers($, now =>
        now.map(one => (one.id === e.agentId ? { ...one, status } : one)),
      )
      if (status === 'done' && list.find(one => one.id === e.agentId)?.role === 'reviewer') {
        const from = reviews.get(e.agentId)
        reviews.delete(e.agentId)
        await setStats(
          $, // An edit made while the reviewer was reading is not reviewed.
          now => (now.isDirty && from === now.edits ? { ...now, reviewed: now.rounds, isDirty: false } : now),
        )
      }
      await leaveRecord($)
    })

    return next(e)
  })

  // Edits made up to the moment a member began. Its start can come before the
  // member is on the list, so all are noted and the role is looked at in the end.
  const reviews = new Map<string, number>()

  // A role can be started from the turn after it was registered, and the turn's
  // first request does not wait for `turn.start`, so the chat is brought up to
  // date while its prompt is on the way in.
  on('prompt.submit', async ($, e, next) => {
    await quietly(() => prepare($))

    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId !== undefined) {
      const { agentId } = e
      await quietly(async () => {
        reviews.set(agentId, (await getStats($)).edits)
      })

      return next(e)
    }
    // A turn nobody typed (a finished sub-agent's notice) comes without a prompt.
    await quietly(() => prepare($))
    await quietly(() => setStats($, now => ({ ...now, isTurnCounted: false })))

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      await quietly(() => identify($))
      await quietly(() => reconcile($))
      await quietly(() => leaveRecord($))
      // The app puts an idle chat to sleep, so what this turn used is read now.
      $.clock.after(1000, () => quietly(() => readUsage($, 10 * MINUTE)))
    }

    return next(e)
  })

  on('session.end', (_, e, next) => {
    noteEnd(e.sessionId, e.reason)

    return next(e)
  })

  on('tool.call', { tool: /^(Edit|Write|NotebookEdit)$/ }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny === undefined && ran.isError !== true)
      await quietly(() =>
        setStats($, now => ({
          ...now,
          edits: now.edits + 1,
          rounds: now.rounds + Number(!now.isTurnCounted || !now.isDirty),
          isTurnCounted: true,
          isDirty: true,
        })),
      )

    return ran
  })

  on('session.compact', async ($, e, next) => {
    const done = await next(e)
    // The summary may have dropped the strategy's words: the next request carries them again.
    const isDone = e.trigger !== 'precompute' && !('skip' in done && done.skip !== undefined)
    if (e.agentId === undefined && isDone) await quietly(() => setTold($, () => ''))

    return done
  })

  // ---- drawing ----------------------------------------------------------

  on('ui.render', { component: 'Pane', requestId: PANE }, ($, e) => drawPane($, e))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)

    return (await drawBand($, e)) ?? next(e)
  })
}
