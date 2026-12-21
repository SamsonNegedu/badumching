import type { AppData, Block, Week } from './types'
import { DAY_KEYS } from './types'
import { goalById } from './goals'
import { plainText } from './text'
import { parseISODate } from './week'
import { planWorkback, workingDaysBetween } from './workback'

/**
 * A goal's reward board: its target, cover, rewards and phases. Rewards and phases are child
 * blocks of the goal so two devices' edits merge per block; progress is computed, never stored.
 */

export interface Reward {
  id: string
  title: string
  detail?: string
  src?: string
}

export interface Phase {
  id: string
  name: string
  done: number
  total: number
  complete: boolean
}

export interface Board {
  id: string
  name: string
  target?: string
  daysLeft?: number
  cover?: string
  rewards: Reward[]
  phases: Phase[]
  /** The first phase with unfinished steps, else the first with none yet. */
  current?: string
}

const DAY = 86_400_000
/** Steps offered for a week when a goal has no target to pace them by. */
const UNDATED_STEPS = 3

function walk(blocks: Block[] | undefined, fn: (b: Block) => void) {
  for (const b of blocks ?? []) {
    fn(b)
    walk(b.children, fn)
  }
}

/** Every to-do that names a phase, by id, from the week, the archive and every page. */
function stepsByPhase(data: AppData): Map<string, Block[]> {
  const out = new Map<string, Block>()
  const take = (b: Block) => {
    if (b.type === 'todo' && b.phaseId) out.set(b.id, b)
  }
  const weeks: Week[] = [...data.archive, data.week]
  for (const w of weeks) for (const d of DAY_KEYS) walk(w.days[d], take)
  for (const l of data.lists) walk(l.items, take)
  const byPhase = new Map<string, Block[]>()
  for (const b of out.values()) byPhase.set(b.phaseId!, [...(byPhase.get(b.phaseId!) ?? []), b])
  return byPhase
}

/** Whole days from `today` to `target`, both local ISO dates. */
export const daysBetween = (today: string, target: string): number =>
  Math.round((parseISODate(target).getTime() - parseISODate(today).getTime()) / DAY)

export function goalBoard(data: AppData, goalId: string, today: string): Board | undefined {
  const g = goalById(data, goalId)
  if (!g) return undefined
  const kids = g.block.children ?? []
  const steps = stepsByPhase(data)
  const phases = kids
    .filter((b) => b.type === 'phase')
    .map((b) => {
      const list = steps.get(b.id) ?? []
      const done = list.filter((s) => s.done).length
      return { id: b.id, name: plainText(b.text).trim(), done, total: list.length, complete: list.length > 0 && done === list.length }
    })
  const target = g.block.target
  return {
    id: g.id,
    name: g.name,
    target,
    daysLeft: target ? daysBetween(today, target) : undefined,
    cover: g.block.src,
    rewards: kids
      .filter((b) => b.type === 'reward')
      .map((b) => ({ id: b.id, title: plainText(b.text).trim(), detail: b.detail, src: b.src })),
    phases,
    current: (phases.find((p) => p.total > 0 && !p.complete) ?? phases.find((p) => p.total === 0))?.id,
  }
}

/** Open steps of a goal not yet on a planned day, in phase order (steps with no phase last). */
function openSteps(data: AppData, goalId: string): Block[] {
  const g = goalById(data, goalId)
  if (!g) return []
  const onWeek = new Set<string>()
  for (const d of DAY_KEYS) if (d !== 'notes') walk(data.week.days[d], (b) => onWeek.add(b.id))
  const order = (g.block.children ?? []).filter((b) => b.type === 'phase').map((b) => b.id)
  const rank = (b: Block) => (b.phaseId && order.includes(b.phaseId) ? order.indexOf(b.phaseId) : order.length)
  const pool = new Map<string, Block>()
  const take = (b: Block) => {
    if (b.type === 'todo' && !b.done && b.goalId === goalId && !onWeek.has(b.id)) pool.set(b.id, b)
  }
  for (const l of data.lists) walk(l.items, take)
  walk(data.week.days.notes, take)
  return [...pool.values()].map((b, i) => ({ b, i })).sort((x, y) => rank(x.b) - rank(y.b) || x.i - y.i).map((x) => x.b)
}

/**
 * This week's share of a goal's open steps: chained in phase order, spaced evenly back from the
 * target with the workback planner, and every step whose planned start falls on or before
 * `weekEnd`. With no target, the next three. Only a proposal: nothing is placed.
 */
export function weekSteps(data: AppData, goalId: string, today: string, weekEnd: string): Block[] {
  const steps = openSteps(data, goalId)
  const target = goalById(data, goalId)?.block.target
  if (!steps.length) return []
  if (!target) return steps.slice(0, UNDATED_STEPS)
  const span = Math.max(1, Math.floor(workingDaysBetween(today, target) / steps.length))
  const cards = steps.map((s, i) => ({ id: s.id, name: s.id, estimate: span, dependsOn: i ? [steps[i - 1].id] : [] }))
  const starts = new Map(planWorkback(cards, target, parseISODate(today)).tasks.map((t) => [t.cardId, t.start]))
  return steps.filter((s) => (starts.get(s.id) ?? today) <= weekEnd)
}
