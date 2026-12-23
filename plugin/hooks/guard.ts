// The decision about one start, as a pure function: what is refused, what is
// rewritten, and under which role it counts.

import type { Layers } from './plan'
import { OTHERS, inForce, isRole } from './plan'
import { family } from './words'

export const PREFIX = 'session-control:'

export type Start = {
  type: string
  /** `core` for Claude Code's own types; an agent file or a plugin's type is another tier. */
  tier: string
  asked: string | undefined
  parentModel: string
  isFork: boolean
  isResume: boolean
  /** 1 for a member the main chat starts, 2 for one that member starts. */
  depth: number
}

export type Verdict =
  | { deny: string; why: 'depth' | 'atOnce' | 'noRole'; limit: string }
  | { deny?: undefined; role: string | null; isNoRole: boolean; model: string; isChanged: boolean }

/** The role a type stands for: one this plugin registered, or an agent file of the role's name. */
export const roleOf = (layers: Layers, type: string, tier: string): string | null => {
  const id = type.startsWith(PREFIX) ? type.slice(PREFIX.length) : tier === 'core' ? '' : type

  return id !== '' && isRole(layers, id) ? id : null
}

export const judge = (layers: Layers, start: Start, running: number): Verdict => {
  const depth = inForce(layers, 'limit.depth')
  if (depth && !start.isResume && start.depth > Number(depth))
    return {
      why: 'depth',
      limit: depth,
      deny:
        depth === '1'
          ? 'Session control: in this project a sub-agent may not start another one. Do this part yourself, or say in your report that it is needed.'
          : `Session control: in this project sub-agents may nest ${depth} deep, and this one would be deeper. Do this part yourself, or say in your report that it is needed.`,
    }

  const atOnce = inForce(layers, 'limit.atOnce')
  if (atOnce && running >= Number(atOnce))
    return {
      why: 'atOnce',
      limit: atOnce,
      deny: `Session control: this project allows ${atOnce} sub-agent(s) at once, and ${running} are running. Wait for one to finish, or do this part yourself.`,
    }

  const role = roleOf(layers, start.type, start.tier)
  const isNoRole = role === null && !start.isFork && (start.tier === 'core' || start.type.startsWith(PREFIX))
  if (isNoRole && !start.isResume && inForce(layers, 'limit.noRole') === 'refuse')
    return {
      why: 'noRole',
      limit: '',
      deny: 'Session control: in this project every sub-agent needs one of the roles of its strategy. Start it again as the role that fits best.',
    }

  // An agent the person or another plugin wrote keeps the model it was written
  // with, and a fork always runs on its parent's.
  const model =
    start.isFork || start.isResume
      ? ''
      : role !== null
        ? inForce(layers, `role.${role}.model`)
        : isNoRole
          ? inForce(layers, OTHERS)
          : ''
  const wouldBe = start.asked ?? (role === null ? start.parentModel : model)

  return { role, isNoRole, model, isChanged: model !== '' && family(wouldBe) !== model }
}
