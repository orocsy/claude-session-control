// The "Usage" page: this week's plan usage and every week kept so far.

import type { EngineInterface, RenderElement } from 'claude-code'

import type { Week } from '../types'
import { attempt, openPane, openSheet } from './act'
import { readUsage } from './meter'
import { getUsage, setView } from './state'
import { HOUR, MINUTE, WEEK, isOlder, isOverlapped, lastRead, models, newest, readAt, split } from './usage'
import type { Lang, Word } from './words'
import { say } from './words'

type Kit = ReturnType<EngineInterface['ui']['resolve']>
type Page = { kit: Kit; lang: Lang; isFull: boolean; surface: string; width: number }

const SHOWN = 8
const DAYS: Record<Lang, readonly string[]> = {
  zh: ['周日', '周一', '周二', '周三', '周四', '周五', '周六'],
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const clock = (date: Date): string =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`

const day = (lang: Lang, at: number): string => {
  const date = new Date(at)

  return lang === 'zh'
    ? `${date.getMonth() + 1}/${date.getDate()}`
    : `${date.getDate()} ${MONTHS[date.getMonth()] ?? ''}`
}

export const dayAndTime = (lang: Lang, at: number): string => {
  const date = new Date(at)

  return `${DAYS[lang][date.getDay()] ?? ''} ${clock(date)}`
}

/** The time alone for today, with its day otherwise, with its date when that is over six days off. */
const moment = (lang: Lang, at: number, now: number): string => {
  if (new Date(at).toDateString() === new Date(now).toDateString()) return clock(new Date(at))

  return now - at > 6 * 24 * HOUR ? `${day(lang, at)} ${clock(new Date(at))}` : dayAndTime(lang, at)
}

/** A week goes by the seven days that end at its reset. */
export const weekName = (lang: Lang, reset: number): string => {
  const from = new Date(reset - WEEK)
  const isOneMonth = from.getMonth() === new Date(reset).getMonth()

  return lang === 'en' && isOneMonth
    ? `${from.getDate()}–${day(lang, reset)}`
    : `${day(lang, reset - WEEK)}–${day(lang, reset)}`
}

const left = (lang: Lang, ms: number): string => {
  const minutes = Math.max(1, Math.floor(ms / MINUTE))
  const hours = Math.floor(minutes / 60)
  if (hours >= 24) return say(lang, 'uDays', Math.floor(hours / 24), hours % 24)

  return hours > 0 ? say(lang, 'uHours', hours, minutes % 60) : say(lang, 'uMinutes', minutes)
}

const bar = ({ kit, surface }: Page, percent: number, width: number): RenderElement => {
  const { Box } = kit
  const isTerminal = surface === 'terminal'
  const height = isTerminal ? 1 : 0.3
  const part = Math.min(100, Math.max(0, Math.round(percent)))

  return (
    <Box
      width={width}
      height={height}
      flexShrink={0}
      backgroundColor={isTerminal ? 'userMessageBackground' : 'promptBorder'}
    >
      {part > 0 && (
        <Box width={`${part}%`} height={height} backgroundColor={part >= 90 ? 'warning' : 'suggestion'} />
      )}
    </Box>
  )
}

export async function usagePage($: EngineInterface, page: Page): Promise<RenderElement> {
  const { kit, lang, isFull, width } = page
  const { Box, Text, Button } = kit
  const { history, lease, source } = await getUsage($)
  const now = await $.clock.now()
  const { current, past } = split(history, now)
  const last = newest(history)
  const every = models(history)
  const nameOf = (id: string) => (id === 'all' ? say(lang, 'uAll') : (history.names[id] ?? id))
  const isFailed = lease.failed > Math.max(lease.read, last === undefined ? 0 : lastRead(last))
  const isStale = current !== null && now - readAt(current) > 2 * HOUR

  const refresh = async (): Promise<void> => {
    const outcome = await readUsage($, MINUTE, true)
    const word: Partial<Record<typeof outcome, Word>> = {
      fresh: 'uFresh',
      busy: 'uBusy',
      noTool: 'uNoRefresh',
    }
    const said = word[outcome]
    await setView($, { toast: said === undefined ? '' : say(lang, said) })
  }

  const problem = (): string => {
    if (isFailed && lease.why === 'none') return say(lang, 'uNone')
    const at = moment(lang, lease.failed, now)
    if (last === undefined)
      return isFailed ? say(lang, 'uFailedNone', at) : say(lang, source === 'own' ? 'uEmptyOwn' : 'uEmpty')
    if (current === null) return say(lang, 'uNew')

    return isFailed ? say(lang, 'uFailed', at, moment(lang, readAt(current), now)) : ''
  }

  const thisWeek = (week: Week): RenderElement => (
    <Box flexDirection="column">
      {['all', ...every]
        .filter(id => week.w[id] !== undefined)
        .map(id => (
          <Box key={`this-${id}`} flexDirection="row" gap={1} alignItems="center">
            <Box width={12} flexShrink={0}>
              <Text wrap="truncate-end">{nameOf(id)}</Text>
            </Box>
            {bar(page, week.w[id]?.p ?? 0, 24)}
            <Text bold {...((week.w[id]?.p ?? 0) >= 90 ? { color: 'warning' } : {})}>
              {week.w[id]?.p}%{isOlder(week, id) ? '*' : ''}
            </Text>
          </Box>
        ))}
      <Text>{say(lang, 'uResets', dayAndTime(lang, week.reset), left(lang, week.reset - now))}</Text>
    </Box>
  )

  // A row is 45 wide and 9 more for each model; the button needs 12 beside it.
  const columns = every.slice(0, isFull ? Math.max(1, Math.floor((width - 45) / 9)) : 1)
  const isRoomy = width >= 45 + 9 * columns.length + 12
  const rows = isFull ? past : past.slice(0, SHOWN)
  const cell = (text: string, width: number, isDim = false) => (
    <Box width={width} flexShrink={0} justifyContent="flex-end">
      {isDim ? <Text dimColor>{text}</Text> : <Text>{text}</Text>}
    </Box>
  )
  const value = (week: Week, id: string): string => {
    const one = week.w[id]

    return one === undefined ? '—' : `${one.p}%${isOlder(week, id) ? '*' : ''}`
  }
  const forget = (week: Week): RenderElement => (
    <Button
      key={`forget-${week.reset}`}
      label={say(lang, 'uForget')}
      onPress={() => openSheet($, { kind: 'forget', reset: week.reset })}
    />
  )
  const row = (week: Week): RenderElement => (
    <Box key={`week-${week.reset}`} flexDirection="column">
      <Box flexDirection="row" gap={1} alignItems="center">
        <Box width={14} flexShrink={0}>
          <Text>{weekName(lang, week.reset)}</Text>
        </Box>
        {bar(page, week.w.all?.p ?? 0, 8)}
        {cell(value(week, 'all'), 10)}
        {columns.map(id => cell(value(week, id), 8))}
        {cell(dayAndTime(lang, readAt(week)), 10, true)}
        {isFull && isRoomy && forget(week)}
      </Box>
      {isOverlapped(history, week) && <Text dimColor>{say(lang, 'uOverlap')}</Text>}
      {isFull && !isRoomy && <Box flexDirection="row">{forget(week)}</Box>}
    </Box>
  )
  const older = [...(current === null ? [] : [current]), ...rows].flatMap(week =>
    (week === current ? every : columns)
      .filter(id => isOlder(week, id))
      .map(id =>
        say(lang, 'uOlder', nameOf(id), weekName(lang, week.reset), dayAndTime(lang, week.w[id]?.at ?? 0)),
      ),
  )
  const note = problem()
  const since = Math.min(...history.weeks.map(one => one.from))

  return (
    <Box flexDirection="column" gap={1}>
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent="space-between" gap={1} flexWrap="wrap">
          <Text bold>{say(lang, 'uThis')}</Text>
          <Box flexDirection="row" gap={1}>
            {current !== null && (
              <Text {...(isStale ? { color: 'warning' } : { dimColor: true })}>
                {say(lang, 'uRead', moment(lang, readAt(current), now))}
              </Text>
            )}
            <Button key="usage-refresh" label={say(lang, 'refresh')} onPress={() => attempt($, refresh)} />
          </Box>
        </Box>
        {note !== '' && <Text {...(isFailed ? { color: 'warning' } : { dimColor: true })}>{note}</Text>}
        {current !== null && thisWeek(current)}
        {source === 'own' && <Text dimColor>{say(lang, 'uPartial')}</Text>}
      </Box>
      <Box flexDirection="column">
        {rows.length === 0 ? (
          <Text bold>{say(lang, 'uPast')}</Text>
        ) : (
          <Box flexDirection="row" gap={1}>
            <Box width={23} flexShrink={0}>
              <Text bold>{say(lang, 'uPast')}</Text>
            </Box>
            {cell(say(lang, 'uAll'), 10, true)}
            {columns.map(id => cell(nameOf(id).slice(0, 8), 8, true))}
            {cell(say(lang, 'uLast'), 10, true)}
          </Box>
        )}
        {rows.length === 0 ? <Text dimColor>{say(lang, 'uNoPast')}</Text> : rows.map(row)}
      </Box>
      <Box flexDirection="column">
        {older.map(text => (
          <Text dimColor>{text}</Text>
        ))}
        {isFull && rows.length > 0 && every.length > columns.length && (
          <Text dimColor>{say(lang, 'uHidden', every.length - columns.length)}</Text>
        )}
        {rows.length > 0 && <Text dimColor>{say(lang, 'uNot')}</Text>}
        {history.weeks.length > 0 && (
          <Text dimColor>{say(lang, source === 'own' ? 'uHowOwn' : 'uHow', day(lang, since))}</Text>
        )}
        {!isFull && past.length > 0 && (
          <Box flexDirection="row">
            <Button
              key="usage-all"
              label={say(lang, 'uWeeks')}
              onPress={() => attempt($, () => openPane($, true))}
            />
          </Box>
        )}
      </Box>
    </Box>
  )
}
