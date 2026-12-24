// The strategy, as plain data. No `$` here, so every rule can be tested alone.
//
// A layer is a flat map: "role.builder.model" -> "opus". A set value replaces
// the one below it and nothing is joined. An absent key falls through:
// this chat only > project > Claude Code's default. In a chat's layer the word
// "default" means Claude Code's default, whatever the project says.

export type Plan = { readonly [key: string]: string }
/** Changes not applied yet; `null` removes the key from its layer. */
export type Pending = { readonly [key: string]: string | null }
export type Scope = 'project' | 'chat'
export type Source = 'default' | Scope
export type Layers = { readonly project: Plan; readonly chat: Plan }
export type Value = { v: string; src: Source; isChanged?: boolean }

export const MODELS = ['fable', 'opus', 'sonnet', 'haiku'] as const
export const EFFORTS = ['low', 'medium', 'high', 'xhigh'] as const
export const TOOLS = ['all', 'run', 'read'] as const
/** 100k is the lowest number Claude Code takes for a sub-agent. */
export const WINDOWS = ['100k', '150k', '200k'] as const

export const WAYS = ['review', 'search', 'debate'] as const
export type Way = (typeof WAYS)[number]
export const WAY_ROLES: Record<Way, readonly string[]> = {
  review: ['builder', 'reviewer'],
  search: ['finder'],
  debate: ['thinker-a', 'thinker-b'],
}

/** What a role this tool knows starts with. `@` names a text in words.ts. */
export const ROLE_START: Record<string, Plan> = {
  builder: {},
  reviewer: { tools: 'run' },
  finder: { model: 'haiku', tools: 'read' },
  'thinker-a': { model: 'fable', tools: 'read' },
  'thinker-b': { model: 'opus', tools: 'read' },
  tester: { model: 'sonnet', tools: 'run' },
  designer: { model: 'fable', tools: 'read' },
  writer: { model: 'sonnet' },
}
export const TEMPLATES = ['tester', 'designer', 'writer'] as const

export const FIELDS = ['model', 'effort', 'tools', 'window'] as const
export type Field = (typeof FIELDS)[number]
export const FIELD_OPTIONS: Record<Field, readonly string[]> = {
  model: MODELS,
  effort: EFFORTS,
  tools: TOOLS,
  window: WINDOWS,
}

export const LIMITS = ['atOnce', 'depth', 'noRole', 'room'] as const
export type Limit = (typeof LIMITS)[number]
export const LIMIT_OPTIONS: Record<Limit, readonly string[]> = {
  atOnce: ['1', '2', '4', '8', '16'],
  depth: ['1', '2', '3'],
  noRole: ['log', 'refuse'],
  room: ['100k', '150k', '200k', '300k'],
}
/** What a project gets with its first strategy, unless it says otherwise. */
export const FIRST_LIMITS: Plan = { 'limit.atOnce': '4', 'limit.depth': '1' }

export const OTHERS = 'role._others.model'
const MAX_ROLES = 20
const MAX_NAME = 40
const MAX_DESC = 300
const MAX_NOTE = 1000
const ROLE_ID = /^[a-z0-9][a-z0-9-]{0,39}$/

const oneLine = (text: string, max: number): string => text.replace(/\s+/g, ' ').trim().slice(0, max)

/** The value as it may be stored under `key`, or `undefined` when it may not. */
export const cleanValue = (key: string, value: unknown): string | undefined => {
  if (typeof value !== 'string' || value === '') return undefined
  const among = (options: readonly string[]) =>
    value === 'default' || options.includes(value) ? value : undefined

  const [head, id = '', field = ''] = key.split('.')
  if (key === 'note') return value.trim().slice(0, MAX_NOTE) || undefined
  if (key === OTHERS) return among(MODELS)
  if (head === 'way' && field === '')
    return (WAYS as readonly string[]).includes(id) ? among(['on', 'off']) : undefined
  if (head === 'limit' && field === '')
    return (LIMITS as readonly string[]).includes(id) ? among(LIMIT_OPTIONS[id as Limit]) : undefined
  if (head !== 'role' || !ROLE_ID.test(id) || key.split('.').length !== 3) return undefined
  if (field === 'name') return oneLine(value, MAX_NAME) || undefined
  if (field === 'desc') return oneLine(value, MAX_DESC) || undefined

  return (FIELDS as readonly string[]).includes(field) ? among(FIELD_OPTIONS[field as Field]) : undefined
}

/** A layer read from disk: whatever is not a value this version knows is left out. */
export const cleanPlan = (raw: unknown): Plan => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {}
  const plan: Record<string, string> = {}
  const roles = new Set<string>()
  for (const [key, value] of Object.entries(raw)) {
    const kept = cleanValue(key, value)
    if (kept === undefined) continue
    const id = key.startsWith('role.') ? (key.split('.')[1] ?? '') : ''
    if (id && id !== '_others' && !roles.has(id)) {
      if (roles.size >= MAX_ROLES) continue
      roles.add(id)
    }
    plan[key] = kept
  }

  return plan
}

export const isEmpty = (layers: Layers): boolean =>
  Object.keys(layers.project).length === 0 && Object.keys(layers.chat).length === 0

/** The stored value seen from `scope`: a chat sees the project's under its own. */
export const saved = (layers: Layers, key: string, scope: Scope): Value => {
  const own = scope === 'chat' ? layers.chat[key] : undefined
  if (own !== undefined) return { v: own, src: 'chat' }
  const shared = layers.project[key]

  return shared === undefined ? { v: '', src: 'default' } : { v: shared, src: 'project' }
}

/** The same with the changes not applied yet on top. */
export const shown = (layers: Layers, pending: Pending, key: string, scope: Scope): Value => {
  const change = pending[key]
  if (change === undefined) return saved(layers, key, scope)
  if (change !== null) return { v: change, src: scope, isChanged: true }
  const below: Value = scope === 'chat' ? saved(layers, key, 'project') : { v: '', src: 'default' }

  return { ...below, isChanged: true }
}

const real = (value: string): string => (value === 'default' ? '' : value)

/** What is in force for a chat: `''` leaves it to Claude Code. */
export const inForce = (layers: Layers, key: string): string => real(saved(layers, key, 'chat').v)

const layerOf = (layers: Layers, scope: Scope): Plan => layers[scope]

const withoutKey = (pending: Pending, key: string): Pending => {
  const { [key]: _gone, ...rest } = pending

  return rest
}

/** `''` means: follow the layer below. A value equal to the stored one is no change. */
export const setValue = (
  layers: Layers,
  pending: Pending,
  scope: Scope,
  key: string,
  value: string,
): Pending => {
  const layer = layerOf(layers, scope)
  if (value === '') return key in layer ? { ...pending, [key]: null } : withoutKey(pending, key)
  if (layer[key] === value) return withoutKey(pending, key)

  return { ...pending, [key]: value }
}

export const isRole = (layers: Layers, id: string): boolean =>
  saved(layers, `role.${id}.name`, 'chat').v !== ''

/** The roles in the order they were added, the project's first. */
export const roleIds = (layers: Layers, scope: Scope = 'chat', pending: Pending = {}): string[] => {
  const ids: string[] = []
  const add = (key: string) => {
    const id = /^role\.([a-z0-9][a-z0-9-]*)\.name$/.exec(key)?.[1]
    if (id !== undefined && !ids.includes(id)) ids.push(id)
  }
  Object.keys(layers.project).forEach(add)
  if (scope === 'chat') Object.keys(layers.chat).forEach(add)
  Object.keys(pending).forEach(add)

  return ids.filter(id => shown(layers, pending, `role.${id}.name`, scope).v !== '')
}

/** Which layer a role is defined in, so only that layer renames or removes it. */
export const roleHome = (layers: Layers, scope: Scope, id: string): Scope => {
  const key = `role.${id}.name`
  if (key in layers.project) return 'project'

  return key in layers.chat ? 'chat' : scope
}

export const waysOn = (layers: Layers, scope: Scope = 'chat', pending: Pending = {}): Way[] =>
  WAYS.filter(way => shown(layers, pending, `way.${way}`, scope).v === 'on')

const addKnownRole = (layers: Layers, pending: Pending, scope: Scope, id: string): Pending => {
  let next = setValue(layers, pending, scope, `role.${id}.name`, `@r_${id}`)
  next = setValue(layers, next, scope, `role.${id}.desc`, `@rd_${id}`)
  for (const [field, value] of Object.entries(ROLE_START[id] ?? {}))
    next = setValue(layers, next, scope, `role.${id}.${field}`, value)

  return next
}

/**
 * The first change to a project with no strategy brings the first limits along,
 * whichever change it is. Only the first: a limit taken out after that stays out.
 */
export const withFirstLimits = (layers: Layers, before: Pending, pending: Pending, scope: Scope): Pending => {
  const isFirst =
    scope === 'project' &&
    Object.keys(layers.project).length === 0 &&
    Object.keys(before).length === 0 &&
    Object.keys(pending).length > 0

  return isFirst ? { ...FIRST_LIMITS, ...pending } : pending
}

/** Turning a way on brings the roles it needs, where the project has none of that name. */
export const toggleWay = (layers: Layers, pending: Pending, scope: Scope, way: Way): Pending => {
  const key = `way.${way}`
  const isOn = shown(layers, pending, key, scope).v === 'on'
  const wanted = isOn ? 'off' : 'on'
  let next: Pending
  if (scope === 'project') {
    next = setValue(layers, pending, scope, key, isOn ? '' : 'on')
  } else {
    const inherited = saved(layers, key, 'project').v === 'on' ? 'on' : 'off'
    next = setValue(layers, pending, scope, key, wanted === inherited ? '' : wanted)
  }
  if (isOn) return next
  for (const id of WAY_ROLES[way])
    if (shown(layers, next, `role.${id}.name`, scope).v === '') next = addKnownRole(layers, next, scope, id)

  return next
}

const toId = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')

/** Adds a role under an id no other role holds; a name with no Latin letters gets a number. */
export const addRole = (
  layers: Layers,
  pending: Pending,
  scope: Scope,
  draft: { template: string; name: string; desc: string },
): Pending => {
  const name = oneLine(draft.name, MAX_NAME)
  if (!name) return pending
  const taken = new Set([...roleIds(layers, 'chat'), ...roleIds(layers, scope, pending)])
  if (taken.size >= MAX_ROLES) return pending
  const wished = toId(name)
  let id = wished
  for (let n = 1; !ROLE_ID.test(id) || taken.has(id); n += 1)
    id = wished ? `${wished.slice(0, 36)}-${n + 1}` : `role-${n}`
  let next = setValue(layers, pending, scope, `role.${id}.name`, name)
  const desc = oneLine(draft.desc, MAX_DESC)
  if (desc) next = setValue(layers, next, scope, `role.${id}.desc`, desc)
  else if (draft.template) next = setValue(layers, next, scope, `role.${id}.desc`, `@rd_${draft.template}`)
  for (const [field, value] of Object.entries(ROLE_START[draft.template] ?? {}))
    next = setValue(layers, next, scope, `role.${id}.${field}`, value)

  return next
}

/** Removes a role with every value under it, and turns off the ways that need it. */
export const removeRole = (layers: Layers, pending: Pending, scope: Scope, id: string): Pending => {
  const prefix = `role.${id}.`
  let next: Pending = Object.fromEntries(Object.entries(pending).filter(([key]) => !key.startsWith(prefix)))
  for (const key of Object.keys(layerOf(layers, scope)))
    if (key.startsWith(prefix)) next = { ...next, [key]: null }
  for (const way of WAYS)
    if (WAY_ROLES[way].includes(id) && shown(layers, next, `way.${way}`, scope).v === 'on')
      next = toggleWay(layers, next, scope, way)

  return next
}

/** One change as the person counts it: a new or removed role is one, not one per field. */
export type Change =
  { kind: 'add'; id: string } | { kind: 'remove'; id: string } | { kind: 'key'; key: string }

export const changes = (layers: Layers, pending: Pending, scope: Scope): Change[] => {
  const list: Change[] = []
  const whole = new Set<string>()
  for (const key of Object.keys(pending)) {
    const id = /^role\.([a-z0-9][a-z0-9-]*)\./.exec(key)?.[1]
    if (id !== undefined) {
      const nameKey = `role.${id}.name`
      const name = pending[nameKey]
      const isNew = typeof name === 'string' && saved(layers, nameKey, scope).v === ''
      if (isNew || name === null) {
        if (!whole.has(id)) list.push({ kind: isNew ? 'add' : 'remove', id })
        whole.add(id)
        continue
      }
    }
    list.push({ kind: 'key', key })
  }

  return list
}

/** The layer after the changes, and what stood under each changed key before. */
export const applyTo = (plan: Plan, pending: Pending): { plan: Plan; before: Pending } => {
  const next: Record<string, string> = { ...plan }
  const before: Record<string, string | null> = {}
  for (const [key, value] of Object.entries(pending)) {
    before[key] = plan[key] ?? null
    if (value === null) delete next[key]
    else next[key] = value
  }

  return { plan: cleanPlan(next), before }
}

const roleOfKey = (key: string): string => (/^role\.[^_]/.test(key) ? (key.split('.')[1] ?? '') : '')

/**
 * What an undo may put back: the values that still stand as that change left
 * them. A role is one unit: when any part of it was changed since, or added to
 * a role that change made, all of it stays, so no role loses half its rules.
 */
export const undoing = (plan: Plan, before: Pending, after: Pending): Pending => {
  const isAsLeft = (key: string) => (plan[key] ?? null) === (after[key] ?? null)
  const touched = new Set([
    ...Object.keys(before)
      .filter(key => !isAsLeft(key))
      .map(roleOfKey),
    ...Object.keys(plan)
      .filter(key => !(key in after) && before[`role.${roleOfKey(key)}.name`] === null)
      .map(roleOfKey),
  ])

  return Object.fromEntries(
    Object.entries(before).filter(([key]) =>
      roleOfKey(key) === '' ? isAsLeft(key) : !touched.has(roleOfKey(key)),
    ),
  )
}

export const toTokens = (size: string): number => (/^\d+k$/.test(size) ? parseInt(size, 10) * 1000 : 0)
