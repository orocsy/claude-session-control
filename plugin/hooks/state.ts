// What the host holds for this chat. A drawing that reads one of these is drawn
// again when it changes. Raise a tag when the fields under it change. The engine
// follows a value only inside the file that declares it, so every read and write
// goes through the functions below.

import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { ChatRow, Entry, Lead, Me, Member, Setup, Stats, Undo, Usage, View } from '../types'
import { NO_HISTORY, NO_LEASE } from './usage'

export const NO_STATS: Stats = {
  starts: 0,
  noRole: 0,
  changed: 0,
  refused: 0,
  workflows: 0,
  rounds: 0,
  reviewed: 0,
  edits: 0,
  isDirty: false,
  isTurnCounted: false,
}

export const FIRST_VIEW: View = {
  tab: 'now',
  scope: 'chat',
  viewed: null,
  open: null,
  sheet: null,
  isMore: false,
  editing: null,
  template: '',
  added: 0,
  toast: '',
}

const me = atom({ plugin: 'session-control', key: 'me' } as const, null, { shape: 'me-1' })
const lang = atom({ plugin: 'session-control', key: 'lang' } as const, 'en')
const layers = atom(
  { plugin: 'session-control', key: 'layers' } as const,
  { project: {}, chat: {} },
  { shape: 'layers-1' },
)
const others = atom(
  { plugin: 'session-control', key: 'others' } as const,
  { project: {}, chat: {} },
  { shape: 'layers-1' },
)
const pending = atom({ plugin: 'session-control', key: 'pending' } as const, {}, { shape: 'pending-1' })
const members = atom({ plugin: 'session-control', key: 'members' } as const, [], { shape: 'members-1' })
const stats = atom({ plugin: 'session-control', key: 'stats' } as const, NO_STATS, { shape: 'stats-1' })
const log = atom({ plugin: 'session-control', key: 'log' } as const, [], { shape: 'log-1' })
const lead = atom(
  { plugin: 'session-control', key: 'lead' } as const,
  { model: '', effort: '', tokens: 0 },
  { shape: 'lead-1' },
)
const swaps = atom({ plugin: 'session-control', key: 'swaps' } as const, {}, { shape: 'swaps-1' })
const chats = atom({ plugin: 'session-control', key: 'chats' } as const, [], { shape: 'chats-1' })
const view = atom({ plugin: 'session-control', key: 'view' } as const, FIRST_VIEW, { shape: 'view-2' })
const undo = atom({ plugin: 'session-control', key: 'undo' } as const, null, { shape: 'undo-2' })
const usage = atom(
  { plugin: 'session-control', key: 'usage' } as const,
  { history: NO_HISTORY, lease: NO_LEASE, source: '', minute: 0 },
  { shape: 'usage-1' },
)
const setup = atom({ plugin: 'session-control', key: 'setup' } as const, null, { shape: 'setup-1' })
const readers = atom({ plugin: 'session-control', key: 'readers' } as const, [] as string[])
const told = atom({ plugin: 'session-control', key: 'told' } as const, '')
const isRoomAsked = atom({ plugin: 'session-control', key: 'isRoomAsked' } as const, false)

type Both = { project: Record<string, string>; chat: Record<string, string> }

export function getMe($: EngineInterface): Promise<Me | null> {
  return read($, me)
}
export function setMe($: EngineInterface, change: (now: Me | null) => Me | null): Promise<Me | null> {
  return update($, me, change)
}

export function getLang($: EngineInterface): Promise<'zh' | 'en'> {
  return read($, lang)
}
export function setLang($: EngineInterface, change: (now: 'zh' | 'en') => 'zh' | 'en'): Promise<'zh' | 'en'> {
  return update($, lang, change)
}

export function getLayers($: EngineInterface): Promise<Both> {
  return read($, layers)
}
export function setLayers($: EngineInterface, change: (now: Both) => Both): Promise<Both> {
  return update($, layers, change)
}

export function getOthers($: EngineInterface): Promise<Both> {
  return read($, others)
}
export function setOthers($: EngineInterface, change: (now: Both) => Both): Promise<Both> {
  return update($, others, change)
}

export function getPending($: EngineInterface): Promise<Record<string, string | null>> {
  return read($, pending)
}
export function setPending(
  $: EngineInterface,
  change: (now: Record<string, string | null>) => Record<string, string | null>,
): Promise<Record<string, string | null>> {
  return update($, pending, change)
}

export function getMembers($: EngineInterface): Promise<Member[]> {
  return read($, members)
}
export function setMembers($: EngineInterface, change: (now: Member[]) => Member[]): Promise<Member[]> {
  // Kept with the conversation, so a resumed chat still has it.
  return update($, members, change, { lasts: 'transcript' })
}

export function getStats($: EngineInterface): Promise<Stats> {
  return read($, stats)
}
export function setStats($: EngineInterface, change: (now: Stats) => Stats): Promise<Stats> {
  // Kept with the conversation, so a resumed chat still has it.
  return update($, stats, change, { lasts: 'transcript' })
}

export function getLog($: EngineInterface): Promise<Entry[]> {
  return read($, log)
}
export function setLog($: EngineInterface, change: (now: Entry[]) => Entry[]): Promise<Entry[]> {
  // Kept with the conversation, so a resumed chat still has it.
  return update($, log, change, { lasts: 'transcript' })
}

export function getLead($: EngineInterface): Promise<Lead> {
  return read($, lead)
}
export function setLead($: EngineInterface, change: (now: Lead) => Lead): Promise<Lead> {
  return update($, lead, change)
}

export function getSwaps($: EngineInterface): Promise<Record<string, string>> {
  return read($, swaps)
}
export function setSwaps(
  $: EngineInterface,
  change: (now: Record<string, string>) => Record<string, string>,
): Promise<Record<string, string>> {
  return update($, swaps, change)
}

export function getChats($: EngineInterface): Promise<ChatRow[]> {
  return read($, chats)
}
export function setChats($: EngineInterface, change: (now: ChatRow[]) => ChatRow[]): Promise<ChatRow[]> {
  return update($, chats, change)
}

export function getView($: EngineInterface): Promise<View> {
  return read($, view)
}
/** Changes the fields given and leaves the rest of the view as it is. */
export function setView($: EngineInterface, change: Partial<View>): Promise<View> {
  return update($, view, now => ({ ...now, ...change }))
}

export function getUndo($: EngineInterface): Promise<Undo | null> {
  return read($, undo)
}
export function setUndo($: EngineInterface, change: (now: Undo | null) => Undo | null): Promise<Undo | null> {
  return update($, undo, change)
}

export function getSetup($: EngineInterface): Promise<Setup | null> {
  return read($, setup)
}
export function setSetup(
  $: EngineInterface,
  change: (now: Setup | null) => Setup | null,
): Promise<Setup | null> {
  return update($, setup, change)
}

export function getTold($: EngineInterface): Promise<string> {
  return read($, told)
}
export function setTold($: EngineInterface, change: (now: string) => string): Promise<string> {
  // Kept with the conversation, so a resumed chat still has it.
  return update($, told, change, { lasts: 'transcript' })
}

export function getIsRoomAsked($: EngineInterface): Promise<boolean> {
  return read($, isRoomAsked)
}
export function setIsRoomAsked($: EngineInterface, change: (now: boolean) => boolean): Promise<boolean> {
  return update($, isRoomAsked, change)
}

/** The members held to reading, by id, as each was when it started. */
export function getReaders($: EngineInterface): Promise<string[]> {
  return read($, readers)
}
export function setReaders($: EngineInterface, change: (now: string[]) => string[]): Promise<string[]> {
  // Kept with the conversation, so a resumed chat still has it.
  return update($, readers, change, { lasts: 'transcript' })
}

export function getUsage($: EngineInterface): Promise<Usage> {
  return read($, usage)
}
export function setUsage($: EngineInterface, change: (now: Usage) => Usage): Promise<Usage> {
  return update($, usage, change)
}
