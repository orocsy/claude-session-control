// Turning the strategy's roles into agent types this chat can start.

import type { EngineInterface } from 'claude-code'

import { PREFIX } from './guard'
import type { Layers } from './plan'
import { inForce, roleIds, saved, toTokens } from './plan'
import type { Lang } from './words'
import { roleName, said } from './words'

type AgentSpec = Parameters<EngineInterface['agent']['register']>[0]

const READ_TOOLS = ['Read', 'Grep', 'Glob', 'Bash', 'WebFetch', 'WebSearch']
const EDIT_TOOLS = ['Edit', 'Write', 'NotebookEdit']

const DUTY: Record<string, string> = {
  builder:
    'Make the change you are asked for and nothing beside it. Run the checks the project has for what you touched.',
  reviewer:
    'Check a change someone else made. Read what changed and the code around it, and run the checks if you can. Change nothing. Report each problem with its file and line, what goes wrong, and how sure you are. If you find none, say so and say what you looked at.',
  finder:
    'Look through many files and bring back only what was asked for: the finding, with file and line. Do not paste long passages.',
  'thinker-a':
    "Answer a design question with one clear proposal: what to do, why, and what it costs. When you are given the other thinker's objections, answer each one and correct your proposal where they are right.",
  'thinker-b':
    'Test a proposal someone else made. Name what is wrong or missing, most serious first, each with a fix. Say plainly where you agree.',
  tester:
    'Run the tests you are pointed to and report what fails, with the message and where it comes from. Do not fix it.',
  designer: 'Propose screens and flows in words, or a rough sketch in text. Write no product code.',
  writer: 'Write or update documentation so that it matches the code as it is now.',
}

const REACH: Record<string, string> = {
  read: 'You may only read. Shell commands that could change anything are refused.',
  run: 'You may run commands, and you have no editing tools. Do not change files through commands either.',
}

export const specOf = (lang: Lang, layers: Layers, id: string): AgentSpec => {
  const value = (field: string) => inForce(layers, `role.${id}.${field}`)
  const name = roleName(lang, layers, id)
  const desc = said(lang, saved(layers, `role.${id}.desc`, 'chat').v)
  const tools = value('tools')
  const model = value('model')
  const effort = value('effort')
  const size = toTokens(value('window'))
  const prompt = [
    `You are "${name}", a member of a small team that works for the main chat.${desc ? ` Your part: ${desc}` : ''}`,
    DUTY[id] ?? 'Do the task you are given and nothing beside it.',
    REACH[tools] ?? '',
    'End with a short report: what you did or found, and what is still open. The main chat reads only that report.',
  ]

  return {
    name: id,
    description: desc || name,
    prompt: prompt.filter(Boolean).join('\n\n'),
    ...(tools === 'read' ? { tools: READ_TOOLS } : {}),
    ...(tools === 'run' ? { disallowedTools: EDIT_TOOLS } : {}),
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
    ...(size ? { autoCompactWindow: size } : {}),
  }
}

/** The name a role is started by: the agent file's where there is one, else this plugin's. */
export const typeOf =
  (files: readonly string[]) =>
  (id: string): string =>
    files.includes(id) ? id : `${PREFIX}${id}`

type Held = { spec: string; dispose: () => Promise<void> }
const held = new Map<string, Held>()

/** Registers what is new or changed and takes away what is gone. Running members keep theirs. */
export async function syncRoles(
  $: EngineInterface,
  lang: Lang,
  layers: Layers,
  files: readonly string[],
): Promise<void> {
  const wanted = roleIds(layers).filter(id => !files.includes(id))
  for (const [id, one] of [...held]) {
    if (wanted.includes(id)) continue
    held.delete(id)
    await one.dispose()
  }
  for (const id of wanted) {
    const spec = specOf(lang, layers, id)
    const key = JSON.stringify(spec)
    if (held.get(id)?.spec === key) continue
    const { dispose } = await $.agent.register(spec)
    held.set(id, { spec: key, dispose })
  }
}
