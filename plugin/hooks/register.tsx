import type { EngineInterface, Register } from 'claude-code'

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
import { judge } from './guard'
import { drawBand, drawPane } from './pane'
import { isEmpty } from './plan'
import { syncRoles } from './roles'
import {
  getLang,
  getLayers,
  getMe,
  getMembers,
  getStats,
  getSwaps,
  setLang,
  setLead,
  setMembers,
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

const settle = async ($: EngineInterface): Promise<void> => {
  await identify($)
  const me = await getMe($)
  await syncRoles($, await getLang($), await layersNow($), me?.files ?? [])
}

export const register: Register = on => {
  // Starts let through whose member is not in Claude Code's list yet.
  let inFlight = 0
  const seen = new Set<string>()
  const runs = new Set<string>()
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
    await quietly(() => prune($))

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

      return next(e)
    }

    const layers = await layersNow($)
    const list = await $.agent.list()
    const kept = await getMembers($)
    const parent = kept.find(one => one.id === e.parentAgentId)
    const running = list.filter(one => isLive(one.status) && one.id !== e.resume?.agentId)
    // A start still on its way may be in the list already, so the two are not added up.
    const unseen = running.filter(one => !seen.has(one.id)).length
    const count = running.length - unseen + Math.max(unseen, inFlight)
    const verdict: Verdict = judge(
      layers,
      {
        type: e.subagentType,
        tier: e.provider.tier,
        asked: e.model,
        parentModel: e.parentModel,
        isFork: e.fork,
        isResume: e.resume !== undefined,
        depth: e.parentAgentId === undefined ? 1 : (parent?.depth ?? 1) + 1,
      },
      count,
    )
    if (verdict.deny !== undefined) {
      await quietly(async () => {
        await setStats($, now => ({ ...now, refused: now.refused + 1 }))
        if (verdict.why === 'atOnce') await note($, 'eAtOnce', String(count), verdict.limit)
        else if (verdict.why === 'depth') await note($, 'eDepth', verdict.limit)
        else await note($, 'eRefused')
      })

      return { deny: verdict.deny }
    }

    inFlight += 1
    const started = await next(verdict.model === '' ? e : { ...e, model: verdict.model }).finally(() => {
      inFlight -= 1
    })
    if (started.deny !== undefined || started.agentId === undefined) return started
    const { agentId, model } = started
    seen.add(agentId)
    await quietly(async () => {
      const lang = await getLang($)
      const before = kept.find(one => one.id === agentId)
      const effort = (await $.agent.list()).find(one => one.id === agentId)?.effort
      const member = {
        id: agentId,
        type: e.subagentType,
        role: verdict.role,
        label: before?.label ?? e.description,
        status: 'running' as const,
        model,
        effort: String(effort ?? before?.effort ?? ''),
        tokens: before?.tokens ?? 0,
        startedAt: await $.clock.now(),
        depth: before?.depth ?? (e.parentAgentId === undefined ? 1 : (parent?.depth ?? 1) + 1),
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
    const member = (await getMembers($)).find(one => one.id === e.agentId)
    if (member === undefined || member.role === null) return next(e)
    const layers = await getLayers($)
    const isRead =
      (layers.chat[`role.${member.role}.tools`] ?? layers.project[`role.${member.role}.tools`]) === 'read'
    if (!isRead || !member.type.startsWith('session-control:')) return next(e)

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

  on('agent.report', async ($, e, next) => {
    await quietly(async () => {
      const status = e.status === 'completed' ? 'done' : e.status
      const list = await setMembers($, now =>
        now.map(one => (one.id === e.agentId ? { ...one, status } : one)),
      )
      if (status === 'done' && list.find(one => one.id === e.agentId)?.role === 'reviewer') {
        const from = reviews.get(e.agentId)
        await setStats(
          $, // An edit made while the reviewer was reading is not reviewed.
          now => (now.isDirty && from === now.edits ? { ...now, reviewed: now.rounds, isDirty: false } : now),
        )
      }
      await leaveRecord($)
    })

    return next(e)
  })

  // Edits made up to the moment a review began, by reviewer.
  const reviews = new Map<string, number>()

  on('turn.start', async ($, e, next) => {
    if (e.agentId !== undefined) {
      await quietly(async () => {
        const isReviewer = (await getMembers($)).some(one => one.id === e.agentId && one.role === 'reviewer')
        if (isReviewer) reviews.set(e.agentId ?? '', (await getStats($)).edits)
      })

      return next(e)
    }
    await quietly(async () => {
      await settle($)
      await pickUp($)
      await tell($)
      await setStats($, now => ({ ...now, isTurnCounted: false }))
    })

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      await quietly(() => reconcile($))
      await quietly(() => leaveRecord($))
    }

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
