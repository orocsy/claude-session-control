// The panel: two screens, "Now" and "Team strategy", and one sheet that says
// what a button will do before it does it. Drawing only reads.

import type { EngineInterface, RenderElement, RenderInput } from 'claude-code'

import type { ChatRow, Entry, Member, Sheet, View } from '../types'
import {
  apply,
  attempt,
  bandText,
  clearChat,
  compactChat,
  edit,
  fillBox,
  memberName,
  messageMember,
  moveMember,
  openBeside,
  openPane,
  openSheet,
  refreshChats,
  remindChat,
  showMore,
  stopMember,
  switchLang,
  takeBack,
  target,
  viewChat,
} from './act'
import type { Change, Layers, Pending, Scope, Value } from './plan'
import {
  FIELDS,
  FIELD_OPTIONS,
  LIMITS,
  LIMIT_OPTIONS,
  MODELS,
  OTHERS,
  TEMPLATES,
  WAYS,
  addRole,
  changes,
  inForce,
  isEmpty,
  removeRole,
  roleHome,
  roleIds,
  saved,
  setValue,
  shown,
  toggleWay,
  waysOn,
} from './plan'
import { forgetWeek, readUsage } from './meter'
import { typeOf } from './roles'
import { MINUTE } from './usage'
import { dayAndTime, usagePage, weekName } from './usagepage'
import {
  NO_STATS,
  getChats,
  getLang,
  getLayers,
  getLead,
  getLog,
  getMe,
  getMembers,
  getOthers,
  getPending,
  getSetup,
  getStats,
  getUndo,
  getView,
  setPending,
  setView,
} from './state'
import type { Defaults, Lang, Word } from './words'
import {
  defaultText,
  isWord,
  keyText,
  modelName,
  roleName,
  said,
  say,
  srcWord,
  valueText,
  wordsFor,
} from './words'

type PaneInput = RenderInput<'Pane'>
type Kit = ReturnType<EngineInterface['ui']['resolve']>

// Text being typed. It is read on a press and never drawn from, so a redraw
// cannot take away what the person is in the middle of writing.
const typed = { name: '', desc: '', message: '', note: { where: '', text: '' } }
// What a field starts with when it is drawn anew: what was typed when a button
// was last pressed, so a look at another screen does not hide what Add will use.
let kept = { name: '', desc: '', note: typed.note }
const keepTyped = (): void => {
  kept = { name: typed.name, desc: typed.desc, note: typed.note }
}
const renamed = new Map<string, string>()

const DOT: Record<string, string> = {
  running: 'success',
  busy: 'success',
  waiting: 'warning',
  idle: 'inactive',
  done: 'inactive',
  stopped: 'inactive',
  failed: 'error',
}

const kilo = (tokens: number): string => String(Math.round(tokens / 1000))

const clock = (at: number): string => {
  const date = new Date(at)

  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

type Draw = {
  kit: Kit
  lang: Lang
  view: View
  layers: Layers
  pending: Pending
  defaults: Defaults
  files: readonly string[]
  isHere: boolean
}

/** A press that fails says so in the panel. */
function press($: EngineInterface, work: () => Promise<unknown>): () => Promise<void> {
  return async () => {
    keepTyped()
    await attempt($, work)
  }
}

const heading = ({ kit }: Draw, title: string, hint = ''): RenderElement => {
  const { Box, Text } = kit

  return (
    <Box flexDirection="row" gap={1} flexWrap="wrap">
      <Text bold>{title}</Text>
      {hint !== '' && <Text dimColor>{hint}</Text>}
    </Box>
  )
}

const source = ({ kit, lang }: Draw, value: Value): RenderElement => {
  const { Text } = kit
  const color = value.isChanged ? 'suggestion' : value.src === 'chat' ? 'warning' : undefined
  const text = say(lang, srcWord(value.src)) + (value.isChanged ? ` · ${say(lang, 'changed')}` : '')

  return color === undefined ? <Text dimColor>{text}</Text> : <Text color={color}>{text}</Text>
}

// ---- Now ----------------------------------------------------------------

async function mainChat($: EngineInterface, draw: Draw, row: ChatRow | null): Promise<RenderElement> {
  const { kit, lang, layers, isHere } = draw
  const { Box, Text, Button } = kit
  const lead = isHere ? await getLead($) : (row?.record?.lead ?? { model: '', effort: '', tokens: 0 })
  const room = inForce(layers, 'limit.room')
  const used = kilo(lead.tokens)
  const line = (word: Word, value: string, buttons: RenderElement | null) => (
    <Box flexDirection="row" justifyContent="space-between" gap={1} flexWrap="wrap">
      <Text>
        <Text dimColor>{say(lang, word)} </Text>
        {value || say(lang, 'notYet')}
      </Text>
      {buttons}
    </Box>
  )
  const open = (sheet: Sheet, word: Word) => (
    <Button key={`open-${sheet.kind}`} label={say(lang, word)} onPress={() => openSheet($, sheet)} />
  )

  return (
    <Box flexDirection="column">
      {heading(draw, say(lang, 'lead'))}
      {line(
        'model',
        lead.model === '' ? '' : modelName(lead.model),
        isHere ? open({ kind: 'mainModel' }, 'changeModel') : null,
      )}
      {line('effort', lead.effort, isHere ? open({ kind: 'mainEffort' }, 'changeEffort') : null)}
      {line(
        'context',
        lead.tokens === 0 ? '' : room ? say(lang, 'contextOf', used, room) : say(lang, 'contextPlain', used),
        isHere ? (
          <Box flexDirection="row" gap={1}>
            {open({ kind: 'compact' }, 'compact')}
            {open({ kind: 'clear' }, 'clear')}
          </Box>
        ) : null,
      )}
    </Box>
  )
}

function memberRow(
  $: EngineInterface,
  draw: Draw,
  member: Omit<Member, 'label'> & { label?: string },
): RenderElement {
  const { kit, lang, layers, view, isHere } = draw
  const { Box, Text, Button } = kit
  const isRunning = member.status === 'running'
  const isOpen = view.open === member.id
  const detail = [modelName(member.model), member.effort, member.tokens > 0 ? `${kilo(member.tokens)}k` : '']
    .filter(Boolean)
    .join(' · ')

  return (
    <Box key={`member-${member.id}`} flexDirection="column">
      <Box flexDirection="row" justifyContent="space-between" gap={1} flexWrap="wrap">
        <Text>
          <Text color={DOT[member.status] ?? 'inactive'}>● </Text>
          <Text bold>{memberName(lang, layers, member)}</Text>
          <Text dimColor>
            {' '}
            {say(lang, member.status)} · {detail}
          </Text>
        </Text>
        {isHere && isRunning && (
          <Box flexDirection="row" gap={1}>
            <Button
              key={`stop-${member.id}`}
              label={say(lang, 'stop')}
              onPress={() => openSheet($, { kind: 'stop', id: member.id })}
            />
            <Button
              key={`more-${member.id}`}
              label={say(lang, isOpen ? 'less' : 'more')}
              onPress={() => setView($, { open: isOpen ? null : member.id })}
            />
          </Box>
        )}
      </Box>
      <Text dimColor wrap="truncate-end">
        {isHere ? (member.label ?? '') : say(lang, 'noTask')}
        {member.role === null && member.type !== 'fork' ? ` · ${say(lang, 'noRole')}` : ''}
      </Text>
      {isHere && isRunning && isOpen && (
        <Box flexDirection="row" gap={1}>
          <Button
            key={`message-${member.id}`}
            label={say(lang, 'message')}
            onPress={() => {
              typed.message = ''

              return openSheet($, { kind: 'message', id: member.id })
            }}
          />
          <Button
            key={`model-${member.id}`}
            label={say(lang, 'memberModel')}
            onPress={() => openSheet($, { kind: 'model', id: member.id })}
          />
        </Box>
      )}
    </Box>
  )
}

const entryText = (lang: Lang, entry: Entry): string =>
  isWord(entry.word) ? say(lang, entry.word, ...entry.args) : entry.word

async function nowScreen($: EngineInterface, draw: Draw, row: ChatRow | null): Promise<RenderElement> {
  const { kit, lang, layers, view, defaults, isHere } = draw
  const { Box, Text, Button } = kit
  const record = row?.record ?? null
  if (!isHere && record === null) return <Text dimColor>{say(lang, 'noPlugin')}</Text>
  const list = isHere ? await getMembers($) : (record?.members ?? [])
  const stats = isHere ? await getStats($) : (record?.stats ?? NO_STATS)
  const log = isHere ? await getLog($) : (record?.log ?? [])
  const running = list.filter(one => one.status === 'running')
  const ended = list.filter(one => one.status !== 'running').slice(0, 5)
  const most = inForce(layers, 'limit.atOnce') || String(defaults.atOnce)
  const isReviewOn = waysOn(layers).includes('review')

  return (
    <Box flexDirection="column" gap={1}>
      {await mainChat($, draw, row)}
      <Box flexDirection="column">
        {heading(draw, say(lang, 'team'), say(lang, 'teamSum', running.length, most))}
        {list.length === 0 && <Text dimColor>{say(lang, 'noTeam')}</Text>}
        {[...running, ...ended].map(member => memberRow($, draw, member))}
      </Box>
      <Box flexDirection="column">
        {heading(draw, say(lang, 'followed'), isEmpty(layers) ? say(lang, 'noPlan') : '')}
        <Text>{say(lang, 'kStarts', stats.starts, stats.noRole)}</Text>
        {!isEmpty(layers) && <Text>{say(lang, 'kHeld', stats.changed, stats.refused)}</Text>}
        {isReviewOn && (
          <Box flexDirection="row" justifyContent="space-between" gap={1} flexWrap="wrap">
            <Text>{say(lang, 'kReview', stats.rounds, stats.reviewed)}</Text>
            {isHere && stats.isDirty && (
              <Button
                key="open-remind"
                label={say(lang, 'remind')}
                onPress={() => openSheet($, { kind: 'remind' })}
              />
            )}
          </Box>
        )}
        {stats.workflows > 0 && <Text dimColor>{say(lang, 'kWorkflow', stats.workflows)}</Text>}
      </Box>
      {log.length > 0 && (
        <Box flexDirection="column">
          {heading(draw, say(lang, 'log'))}
          {log.slice(0, 8).map(entry => (
            <Text>
              <Text dimColor>{clock(entry.at)} </Text>
              {entryText(lang, entry)}
            </Text>
          ))}
        </Box>
      )}
      {isHere && (
        <Box flexDirection="column">
          <Button
            key="extra"
            plain
            label={`${view.isMore ? '▾' : '▸'} ${say(lang, 'extra')}`}
            onPress={press($, () => showMore($))}
          />
          {view.isMore && (await extra($, draw))}
        </Box>
      )}
    </Box>
  )
}

const COMMANDS: readonly (readonly [string, Word])[] = [
  ['/model', 'cModel'],
  ['/compact', 'cCompact'],
  ['/clear', 'cClear'],
  ['/control', 'cControl'],
  ['/control all', 'cAll'],
  ['/strategy', 'cStrategy'],
]

async function extra($: EngineInterface, draw: Draw): Promise<RenderElement> {
  const { kit, lang } = draw
  const { Box, Text, Button } = kit
  const setup = await getSetup($)

  return (
    <Box flexDirection="column" gap={1}>
      <Box flexDirection="column">
        {heading(draw, say(lang, 'commands'))}
        {COMMANDS.map(([command, word]) => (
          <Box flexDirection="row" justifyContent="space-between" gap={1} flexWrap="wrap">
            <Text>
              <Text mono>{command}</Text>
              <Text dimColor> {say(lang, word)}</Text>
            </Text>
            <Button
              key={`fill-${command}`}
              label={say(lang, 'fill')}
              onPress={press($, () => fillBox($, command))}
            />
          </Box>
        ))}
      </Box>
      {setup !== null && (
        <Box flexDirection="column">
          {heading(draw, say(lang, 'setup'))}
          <Text>
            {setup.agents.length === 0
              ? say(lang, 'setupAgentsNone')
              : say(lang, 'setupAgents', setup.agents.length, setup.agents.join(say(lang, 'sep')))}
          </Text>
          <Text>{say(lang, 'setupWorkflows', setup.workflows)}</Text>
        </Box>
      )}
    </Box>
  )
}

// ---- Team strategy --------------------------------------------------------

// A Select's options need a value each: this one stands for "follow the layer below".
const FOLLOW = 'follow'

function picker(
  $: EngineInterface,
  draw: Draw,
  key: string,
  label: string,
  options: readonly string[],
): RenderElement {
  const { kit, lang, view, layers, pending, defaults } = draw
  const { Box, Select } = kit
  const now = shown(layers, pending, key, view.scope)
  const below = saved(layers, key, 'project')
  const isFollowing = view.scope === 'chat' && below.src === 'project'
  const first = isFollowing
    ? say(lang, 'optProject', valueText(lang, key, below.v, defaults))
    : say(lang, 'optDefault', defaultText(lang, key, defaults))
  const list = [
    { value: FOLLOW, label: first },
    ...(isFollowing
      ? [{ value: 'default', label: say(lang, 'optBack', defaultText(lang, key, defaults)) }]
      : []),
    ...options.map(value => ({ value, label: valueText(lang, key, value, defaults) })),
  ]
  const own = now.src === view.scope && list.some(one => one.value === now.v) ? now.v : FOLLOW

  return (
    <Box key={`field-${key}`} flexDirection="row" gap={1} alignItems="center" flexWrap="wrap">
      <Select
        key={key}
        label={label}
        value={own}
        options={list}
        onSelect={value =>
          void edit($, (at, before, scope) => setValue(at, before, scope, key, value === FOLLOW ? '' : value))
        }
      />
      {source(draw, now)}
    </Box>
  )
}

function wayRow($: EngineInterface, draw: Draw, way: (typeof WAYS)[number]): RenderElement {
  const { kit, lang, view, layers, pending } = draw
  const { Box, Text, Button } = kit
  const now = shown(layers, pending, `way.${way}`, view.scope)
  const isOn = now.v === 'on'

  return (
    <Box key={`way-${way}`} flexDirection="column">
      <Box flexDirection="row" justifyContent="space-between" gap={1} flexWrap="wrap">
        <Text>
          <Text color={isOn ? 'success' : 'inactive'}>● </Text>
          <Text bold>{say(lang, `way_${way}`)}</Text>
          <Text dimColor> {say(lang, isOn ? 'on' : 'off')}</Text>
        </Text>
        <Box flexDirection="row" gap={1}>
          {source(draw, now)}
          <Button
            key={`toggle-${way}`}
            label={say(lang, isOn ? 'turnOff' : 'turnOn')}
            onPress={() => edit($, (at, before, scope) => toggleWay(at, before, scope, way))}
          />
        </Box>
      </Box>
      <Text>{say(lang, `way_${way}_d`)}</Text>
      <Text dimColor>{say(lang, `way_${way}_h`)}</Text>
    </Box>
  )
}

function roleRow($: EngineInterface, draw: Draw, id: string): RenderElement {
  const { kit, lang, view, layers, pending, files } = draw
  const { Box, Text, Button, Input } = kit
  const nameKey = `role.${id}.name`
  const descKey = `role.${id}.desc`
  const isFile = files.includes(id)
  const isOwn = roleHome(layers, view.scope, id) === view.scope
  const isEditing = view.editing === id && isOwn
  const text = (key: string) => said(lang, shown(layers, pending, key, view.scope).v)
  const keep = (key: string, value: string) =>
    edit($, (at, before, scope) => setValue(at, before, scope, key, value.replace(/\s+/g, ' ').trim()))
  const finish = async () => {
    for (const key of [nameKey, descKey]) {
      const value = renamed.get(key)
      renamed.delete(key)
      if (value !== undefined && value.trim() !== '' && value.trim() !== text(key)) await keep(key, value)
    }
    await setView($, { editing: null })
  }

  return (
    <Box key={`role-${id}`} flexDirection="column">
      <Box flexDirection="row" justifyContent="space-between" gap={1} flexWrap="wrap">
        <Text>
          <Text bold>{roleName(lang, layers, id, view.scope, pending)}</Text>
          <Text dimColor> {typeOf(files)(id)}</Text>
        </Text>
        {isOwn ? (
          <Box flexDirection="row" gap={1}>
            <Button
              key={`edit-${id}`}
              label={say(lang, isEditing ? 'editDone' : 'edit')}
              onPress={press($, async () => {
                if (isEditing) return finish()
                renamed.clear()
                await setView($, { editing: id })
              })}
            />
            <Button
              key={`remove-${id}`}
              label={say(lang, 'remove')}
              onPress={() => edit($, (at, before, scope) => removeRole(at, before, scope, id))}
            />
          </Box>
        ) : (
          <Text dimColor>{say(lang, 'inProject')}</Text>
        )}
      </Box>
      {isEditing ? (
        <Box flexDirection="column">
          <Input
            key={`name-${id}`}
            label={say(lang, 'name')}
            value={text(nameKey)}
            onInput={value => void renamed.set(nameKey, value)}
            onSubmit={value => {
              renamed.set(nameKey, value)
              void finish()
            }}
          />
          <Input
            key={`desc-${id}`}
            label={say(lang, 'desc')}
            value={text(descKey)}
            onInput={value => void renamed.set(descKey, value)}
            onSubmit={value => {
              renamed.set(descKey, value)
              void finish()
            }}
          />
        </Box>
      ) : (
        <Text dimColor>{text(descKey)}</Text>
      )}
      <Box flexDirection="row" columnGap={2} flexWrap="wrap">
        {FIELDS.filter(field => !isFile || field === 'model').map(field =>
          picker($, draw, `role.${id}.${field}`, say(lang, `f_${field}`), FIELD_OPTIONS[field]),
        )}
      </Box>
      {isFile && <Text dimColor>{say(lang, 'byFile', id)}</Text>}
    </Box>
  )
}

function newRole($: EngineInterface, draw: Draw): RenderElement {
  const { kit, lang, view, layers, pending } = draw
  const { Box, Button, Input, Select } = kit
  const add = async () => {
    if (typed.name.trim() === '') {
      await setView($, { toast: say(lang, 'needName') })

      return
    }
    const draft = { template: view.template, name: typed.name, desc: typed.desc }
    if (addRole(layers, pending, view.scope, draft) === pending) {
      await setView($, { toast: say(lang, 'tooMany') })

      return
    }
    await edit($, (at, before, scope) => addRole(at, before, scope, draft))
    typed.name = ''
    typed.desc = ''
    keepTyped()
    await setView($, { template: '', added: view.added + 1, toast: '' })
  }
  // A new key once a role was added empties the fields.
  const turn = view.added

  return (
    <Box flexDirection="column">
      {heading(draw, say(lang, 'addRole'))}
      <Select
        key="template"
        label={say(lang, 'template')}
        value={view.template || 'blank'}
        options={[
          { value: 'blank', label: say(lang, 'blank') },
          ...TEMPLATES.map(value => ({ value, label: said(lang, `@r_${value}`) })),
        ]}
        onSelect={value => void setView($, { template: value === 'blank' ? '' : value })}
      />
      <Input
        key={`new-name-${turn}`}
        label={say(lang, 'name')}
        value={kept.name}
        onInput={value => {
          typed.name = value
        }}
        onSubmit={value => {
          typed.name = value
          void add()
        }}
      />
      <Input
        key={`new-desc-${turn}`}
        label={say(lang, 'desc')}
        value={kept.desc}
        onInput={value => {
          typed.desc = value
        }}
        onSubmit={value => {
          typed.desc = value
          void add()
        }}
      />
      <Box flexDirection="row">
        <Button key="add-role" label={say(lang, 'add')} onPress={press($, add)} />
      </Box>
    </Box>
  )
}

function chatWords($: EngineInterface, draw: Draw): RenderElement {
  const { kit, lang, view, layers, pending, files } = draw
  const { Box, Text, Button, Input } = kit
  const words = wordsFor(lang, layers, typeOf(files), view.scope, pending)
  const now = shown(layers, pending, 'note', view.scope)
  const isOwn = now.src === view.scope && now.v !== ''
  const where = `${view.scope}-${view.viewed ?? 'here'}`
  const keep = (value: string) => {
    typed.note = { where, text: '' }
    keepTyped()

    return edit($, (at, before, scope) => setValue(at, before, scope, 'note', value.trim().slice(0, 1000)))
  }

  return (
    <Box flexDirection="column">
      {heading(draw, say(lang, 'words'), say(lang, 'asked'))}
      <Text dimColor>{say(lang, 'wordsHint')}</Text>
      <Box borderStyle="round" borderColor="promptBorder" paddingX={1}>
        <Text>{words || say(lang, 'wordsNone')}</Text>
      </Box>
      <Input
        key={`note-${where}`}
        label={say(lang, 'wordsOwn')}
        value={kept.note.where === where && kept.note.text !== '' ? kept.note.text : isOwn ? now.v : ''}
        onInput={value => {
          typed.note = { where, text: value }
        }}
        onSubmit={value => void keep(value)}
      />
      <Box flexDirection="row" gap={1}>
        <Button
          key="use-note"
          label={say(lang, 'use')}
          onPress={press($, async () => {
            if (typed.note.where === where && typed.note.text.trim() !== '') await keep(typed.note.text)
          })}
        />
        {isOwn && (
          <Button
            key="drop-note"
            label={say(lang, 'drop')}
            onPress={press($, async () => {
              await keep('')
            })}
          />
        )}
        {source(draw, now)}
      </Box>
    </Box>
  )
}

async function planScreen($: EngineInterface, draw: Draw): Promise<RenderElement> {
  const { kit, lang, view, layers, pending } = draw
  const { Box, Text, Button, Select } = kit
  const undo = await getUndo($)
  const owner = (await target($)).chat
  const isOpenChange = Object.keys(pending).length > 0
  const isUndoable = undo !== null && undo.owner === owner && !isOpenChange

  return (
    <Box flexDirection="column" gap={1}>
      <Box flexDirection="column">
        {isOpenChange ? (
          <Text>
            {say(lang, 'scopeQ')}:{' '}
            <Text bold>{say(lang, view.scope === 'chat' ? 'scopeChat' : 'scopeProject')}</Text>
            <Text dimColor> {say(lang, 'tFirst')}</Text>
          </Text>
        ) : (
          <Select
            key="scope"
            label={say(lang, 'scopeQ')}
            value={view.scope}
            options={[
              { value: 'chat', label: say(lang, 'scopeChat') },
              { value: 'project', label: say(lang, 'scopeProject') },
            ]}
            onSelect={value =>
              void press($, async () => {
                if (value === 'project' && (await refreshChats($))) return
                await setView($, {
                  scope: value === 'project' ? 'project' : 'chat',
                  editing: null,
                  toast: '',
                })
              })()
            }
          />
        )}
        <Text dimColor>{view.scope === 'chat' ? say(lang, 'scopeHint') : await projectLine($, draw)}</Text>
      </Box>
      {isUndoable && (
        <Box flexDirection="row" justifyContent="space-between" gap={1}>
          <Text>{say(lang, 'undoLine')}</Text>
          <Button key="undo" label={say(lang, 'undo')} onPress={press($, () => takeBack($))} />
        </Box>
      )}
      <Box flexDirection="column" gap={1}>
        {heading(draw, say(lang, 'ways'), say(lang, 'waysNone'))}
        {WAYS.map(way => wayRow($, draw, way))}
      </Box>
      <Box flexDirection="column" gap={1}>
        {heading(draw, say(lang, 'roles'), say(lang, 'rolesHint'))}
        {roleIds(layers, view.scope, pending).map(id => roleRow($, draw, id))}
        <Box flexDirection="column">
          <Text bold>{say(lang, 'others')}</Text>
          <Text dimColor>{say(lang, 'othersHint')}</Text>
          {picker($, draw, OTHERS, say(lang, 'f_model'), MODELS)}
        </Box>
        <Text dimColor>
          {say(lang, 'toolsHint')} {say(lang, 'windowHint')}
        </Text>
        {newRole($, draw)}
      </Box>
      <Box flexDirection="column">
        {heading(draw, say(lang, 'limits'))}
        {LIMITS.map(limit => (
          <Box flexDirection="row" gap={1} alignItems="center" flexWrap="wrap">
            {picker($, draw, `limit.${limit}`, say(lang, `l_${limit}`), LIMIT_OPTIONS[limit])}
            <Text dimColor>{say(lang, limit === 'room' ? 'asked' : 'enforced')}</Text>
          </Box>
        ))}
      </Box>
      {chatWords($, draw)}
    </Box>
  )
}

/** Open changes belong to the chat and scope on show: they are applied or dropped before moving on. */
async function isHeldBack($: EngineInterface): Promise<boolean> {
  if (Object.keys(await getPending($)).length === 0) return false
  await setView($, { toast: say(await getLang($), 'tFirst') })

  return true
}

async function goTo($: EngineInterface, key: string | null): Promise<void> {
  if (await isHeldBack($)) return
  await viewChat($, key)
}

async function runningIn($: EngineInterface, draw: Draw): Promise<string[]> {
  const { lang } = draw
  const { project } = await target($)
  const me = await getMe($)
  const rows = await getChats($)
  const names = rows
    .filter(row => row.project === project && row.state !== 'stopped' && row.key !== me?.chat)
    .map(row => row.title || say(lang, 'untitled'))

  return me !== null && me.project === project ? [say(lang, 'here'), ...names] : names
}

async function projectLine($: EngineInterface, draw: Draw): Promise<string> {
  const { lang } = draw
  const { project } = await target($)
  const name = project.split(/[\\/]/).filter(Boolean).at(-1) ?? project
  const names = await runningIn($, draw)

  return names.length === 0
    ? say(lang, 'projectLineNone', name)
    : say(lang, 'projectLine', name, names.join(say(lang, 'sep')))
}

// ---- the sheet ------------------------------------------------------------

const EFFECT: Record<string, readonly [Word, Word]> = {
  way: ['wWay', 'asked'],
  note: ['wNote', 'asked'],
  room: ['wRoom', 'asked'],
  limit: ['wLimit', 'enforced'],
  others: ['wOthers', 'enforced'],
  role: ['wRole', 'enforced'],
  remove: ['wRemove', 'enforced'],
}

const effectOf = (change: Change): readonly [Word, Word] => {
  const part =
    change.kind === 'remove'
      ? 'remove'
      : change.kind === 'add'
        ? 'role'
        : change.key === 'limit.room'
          ? 'room'
          : change.key === OTHERS
            ? 'others'
            : (change.key.split('.')[0] ?? '')

  return EFFECT[part] ?? ['wRole', 'enforced']
}

const changeRow = (draw: Draw, change: Change): RenderElement => {
  const { kit, lang, view, layers, pending, defaults } = draw
  const { Box, Text } = kit
  const [when, how] = effectOf(change)
  const from = (key: string) => valueText(lang, key, saved(layers, key, view.scope).v, defaults)
  const to = (key: string) => valueText(lang, key, shown(layers, pending, key, view.scope).v, defaults)
  const title =
    change.kind === 'add'
      ? say(lang, 'cAdd', roleName(lang, layers, change.id, view.scope, pending))
      : change.kind === 'remove'
        ? say(lang, 'cRemove', roleName(lang, layers, change.id, view.scope, pending))
        : `${keyText(lang, layers, pending, view.scope, change.key)}: ${from(change.key)} → ${to(change.key)}`
  const fields =
    change.kind === 'add'
      ? FIELDS.map(field => `role.${change.id}.${field}`)
          .filter(key => typeof pending[key] === 'string')
          .map(key => `${say(lang, `f_${key.split('.')[2]}` as Word)} ${to(key)}`)
          .join(' · ')
      : ''

  return (
    <Box flexDirection="column">
      <Text bold>{title}</Text>
      {fields !== '' && <Text>{fields}</Text>}
      <Text dimColor>
        {say(lang, how)} · {say(lang, when)}
      </Text>
    </Box>
  )
}

async function sheetScreen(
  $: EngineInterface,
  draw: Draw,
  sheet: Sheet,
  chatTitle: string,
): Promise<RenderElement> {
  const { kit, lang, view, layers, pending } = draw
  const { Box, Text, Button, Input } = kit
  const member = 'id' in sheet ? (await getMembers($)).find(one => one.id === sheet.id) : undefined
  const name = member === undefined ? '' : memberName(lang, layers, member)
  const close = <Button key="cancel" label={say(lang, 'cancel')} onPress={() => openSheet($, null)} />
  const go = (word: Word, work: () => Promise<unknown>) => (
    <Button key="go" label={say(lang, word)} variant="primary" onPress={press($, work)} />
  )
  const page = (
    title: string,
    lines: readonly string[],
    body: RenderElement | null,
    buttons: RenderElement[],
  ) => (
    <Box flexDirection="column" gap={1}>
      <Text bold>{title}</Text>
      {body}
      <Box flexDirection="column">
        {lines.map(line => (
          <Text dimColor>{line}</Text>
        ))}
      </Box>
      <Box flexDirection="row" gap={1} flexWrap="wrap">
        {buttons}
      </Box>
    </Box>
  )
  const words = (...keys: Word[]) => keys.map(key => say(lang, key))
  const task = member?.label ? <Text>{member.label}</Text> : null

  switch (sheet.kind) {
    case 'plan': {
      const names = view.scope === 'project' ? await runningIn($, draw) : []
      const affects =
        view.scope === 'chat'
          ? say(lang, 'affectsChat', chatTitle)
          : names.length === 0
            ? say(lang, 'affectsNone')
            : say(lang, 'affects', names.join(say(lang, 'sep')))
      const list = (
        <Box flexDirection="column" gap={1}>
          {changes(layers, pending, view.scope).map(change => changeRow(draw, change))}
        </Box>
      )

      return page(say(lang, 'sheetPlan'), [affects, say(lang, 'kept')], list, [
        close,
        go('apply', () => apply($)),
      ])
    }
    case 'stop':
      return page(say(lang, 'stopTitle', name), words('stop1', 'stop2'), task, [
        close,
        go('stopGo', () => stopMember($, sheet.id)),
      ])
    case 'message': {
      const send = async (text: string) => {
        typed.message = text
        if (await messageMember($, sheet.id, text)) typed.message = ''
      }
      const field = (
        <Box flexDirection="column">
          {task}
          <Input
            key={`text-${sheet.id}`}
            placeholder={say(lang, 'messageHint')}
            submitLabel={say(lang, 'send')}
            onInput={value => {
              typed.message = value
            }}
            onSubmit={value => void press($, () => send(value))()}
          />
        </Box>
      )

      return page(say(lang, 'messageTitle', name), words('message1', 'message2'), field, [
        close,
        go('send', () => send(typed.message)),
      ])
    }
    case 'model':
      return page(say(lang, 'modelTitle', name), words('model1', 'model2', 'model3'), task, [
        close,
        ...MODELS.map(model => (
          <Button
            key={`to-${model}`}
            label={say(lang, 'switchTo', modelName(model))}
            onPress={press($, () => moveMember($, sheet.id, model))}
          />
        )),
      ])
    case 'compact':
      return page(say(lang, 'compactTitle'), words('compact1', 'compact2'), null, [
        close,
        go('yes', () => compactChat($)),
      ])
    case 'clear':
      return page(say(lang, 'clearTitle'), words('clear1', 'clear2'), null, [
        close,
        go('yes', () => clearChat($)),
      ])
    case 'remind':
      return page(say(lang, 'remindTitle'), words('remind1', 'remind2'), null, [
        close,
        go('yes', () => remindChat($)),
      ])
    case 'forget': {
      const week = weekName(lang, sheet.reset)

      return page(
        say(lang, 'uForgetTitle', week),
        [say(lang, 'uForgetEnd', dayAndTime(lang, sheet.reset)), say(lang, 'uForget1')],
        null,
        [
          close,
          go('uForgetGo', async () => {
            await forgetWeek($, sheet.reset)
            await setView($, { sheet: null, toast: say(lang, 'uForgot', week) })
          }),
        ],
      )
    }
    case 'mainModel':
      return page(say(lang, 'mainModelTitle'), words('mainModel1', 'mainModel2', 'mainOnly'), null, [
        <Button key="cancel" label={say(lang, 'gotIt')} onPress={() => openSheet($, null)} />,
      ])
    case 'mainEffort':
      return page(say(lang, 'mainEffortTitle'), words('mainEffort1', 'mainOnly'), null, [
        <Button key="cancel" label={say(lang, 'gotIt')} onPress={() => openSheet($, null)} />,
      ])
  }
}

// ---- the frame ------------------------------------------------------------

function chatList($: EngineInterface, draw: Draw, rows: readonly ChatRow[], current: string): RenderElement {
  const { kit, lang } = draw
  const { Box, Text, Button } = kit
  const projects = [...new Set(rows.map(row => row.project))]

  return (
    <Box flexDirection="column" gap={1} width="30%" minWidth={24} flexShrink={0}>
      <Box flexDirection="row" justifyContent="space-between" gap={1}>
        <Text bold>{say(lang, 'openAll')}</Text>
        <Button key="refresh" label={say(lang, 'refresh')} onPress={press($, () => refreshChats($))} />
      </Box>
      {rows.length === 0 && <Text dimColor>{say(lang, 'noChats')}</Text>}
      {projects.map(project => (
        <Box key={`project-${project}`} flexDirection="column">
          <Text bold>{rows.find(row => row.project === project)?.projectName ?? project}</Text>
          {rows
            .filter(row => row.project === project)
            .slice(0, 12)
            .map(row => (
              <Button key={`chat-${row.key}`} plain onPress={press($, () => goTo($, row.key))}>
                <Text color={DOT[row.state] ?? 'inactive'}>● </Text>
                <Text bold={row.key === current}>{row.title || say(lang, 'untitled')}</Text>
                <Text dimColor> {say(lang, row.state)}</Text>
              </Button>
            ))}
        </Box>
      ))}
    </Box>
  )
}

export async function drawPane($: EngineInterface, e: PaneInput): Promise<RenderElement> {
  const kit = $.ui.resolve(e) as Kit
  const { Box, Text, Button } = kit
  const [lang, me, view, pending, rows] = [
    await getLang($),
    await getMe($),
    await getView($),
    await getPending($),
    await getChats($),
  ]
  const isFull = e.props.placement === 'full'
  const row = view.viewed === null ? null : (rows.find(one => one.key === view.viewed) ?? null)
  const isHere = row === null
  const { concurrent, depth } = await $.agent.limits()
  const draw: Draw = {
    kit,
    lang,
    view,
    pending,
    layers: isHere ? await getLayers($) : await getOthers($),
    defaults: { atOnce: concurrent, depth },
    files: isHere ? (me?.files ?? []) : [],
    isHere,
  }
  if (e.props.placement === 'widget') {
    const running = (await getMembers($)).filter(one => one.status === 'running').length

    return <Text>{say(lang, 'band', running)}</Text>
  }

  const title = (isHere ? me?.title : row.title) || say(lang, 'untitled')
  const project = (isHere ? me?.projectName : row.projectName) ?? ''
  const count = changes(draw.layers, pending, view.scope as Scope).length
  const tab = (id: View['tab'], word: Word) => (
    <Button
      key={`tab-${id}`}
      label={say(lang, word)}
      {...(view.tab === id ? { variant: 'primary' as const } : {})}
      onPress={press($, async () => {
        await setView($, { tab: id, sheet: null, toast: '' })
        if (id === 'usage') await readUsage($, 5 * MINUTE)
      })}
    />
  )
  const body = (
    <Box flexDirection="column" gap={1} flexGrow={1}>
      {view.tab === 'usage' ? (
        <Text bold>{say(lang, 'uScope')}</Text>
      ) : (
        <Box flexDirection="column">
          <Box flexDirection="row" justifyContent="space-between" gap={1} flexWrap="wrap">
            <Text bold inverse={!isHere}>
              {project} › {title}
            </Text>
            <Text {...(isHere ? { color: 'success' } : { color: 'warning' })}>
              {say(lang, isHere ? 'here' : 'other')}
            </Text>
          </Box>
          {!isHere && <Text dimColor>{say(lang, 'otherLine')}</Text>}
          {!isHere && (
            <Box flexDirection="row" gap={1}>
              <Button key="go-here" label={say(lang, 'goHere')} onPress={press($, () => goTo($, null))} />
              {me?.canOpenBeside === true && row.host !== null && row.state !== 'stopped' && (
                <Button
                  key="beside"
                  label={say(lang, 'openBeside')}
                  onPress={press($, () => openBeside($, row.host ?? ''))}
                />
              )}
            </Box>
          )}
        </Box>
      )}
      <Box flexDirection="row" gap={1} flexWrap="wrap">
        {tab('now', 'now')}
        {tab('plan', 'plan')}
        {tab('usage', 'usage')}
        {!isFull && (
          <Button key="open-all" label={say(lang, 'openAll')} onPress={press($, () => openPane($, true))} />
        )}
        <Button key="lang" label={say(lang, 'lang')} onPress={press($, () => switchLang($))} />
      </Box>
      {view.toast !== '' && <Text color="suggestion">{view.toast}</Text>}
      {view.sheet !== null
        ? await sheetScreen($, draw, view.sheet, title)
        : view.tab === 'now'
          ? await nowScreen($, draw, row)
          : view.tab === 'usage'
            ? await usagePage($, { kit, lang, isFull, surface: e.surface, width: e.props.bodyColumns })
            : await planScreen($, draw)}
      {view.sheet === null && view.tab === 'plan' && count > 0 && (
        <Box flexDirection="row" justifyContent="space-between" gap={1} flexWrap="wrap">
          <Text bold>{say(lang, 'pending', count)}</Text>
          <Box flexDirection="row" gap={1}>
            <Button
              key="discard"
              label={say(lang, 'discard')}
              onPress={press($, async () => {
                await setPending($, () => ({}))
              })}
            />
            <Button
              key="review"
              label={say(lang, 'review')}
              variant="primary"
              onPress={press($, async () => {
                // The sheet names the chats that run now.
                if (view.scope === 'project' && (await refreshChats($))) return
                await openSheet($, { kind: 'plan' })
              })}
            />
          </Box>
        </Box>
      )}
    </Box>
  )

  // The usage is no chat's own, so that page has no list of chats beside it.
  return isFull && view.tab !== 'usage' ? (
    <Box flexDirection="row" gap={2}>
      {chatList($, draw, rows, row?.key ?? me?.chat ?? '')}
      {body}
    </Box>
  ) : (
    body
  )
}

export async function drawBand(
  $: EngineInterface,
  e: RenderInput<'AbovePrompt'>,
): Promise<RenderElement | null> {
  const text = await bandText($)
  if (text === null) return null
  const { Box, Text, Button } = $.ui.resolve(e) as Kit
  const lang = await getLang($)

  return (
    <Box flexDirection="row" gap={1}>
      <Text dimColor>
        {text.team} · {text.plan}
      </Text>
      <Button key="open-control" label={say(lang, 'open')} onPress={press($, () => openPane($, false))} />
    </Box>
  )
}
