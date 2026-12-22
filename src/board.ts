import type { Loc } from './store'
import type { AppData, Block, Week } from './types'
import { DAY_KEYS } from './types'
import { goalById, goals } from './goals'
import { plainText } from './text'
import { parseISODate } from './week'
import { planWorkback, workingDaysBetween } from './workback'
import { weekRoom } from './capacity'
import { toISODate } from './week'

/**
 * A goal's reward board: its target, cover, rewards and phases. Rewards and phases are child
 * blocks of the goal so two devices' edits merge per block; progress is computed, never stored.
 */

export interface Reward {
  id: string
  title: string
  detail?: string
  src?: string
  /** Set when the reward is for finishing one phase rather than the whole goal. */
  phaseId?: string
}

/** One piece of a goal's vision board: a picture or a quote. */
export interface VisionItem {
  id: string
  src?: string
  quote?: string
}

export interface Phase {
  id: string
  name: string
  done: number
  total: number
  complete: boolean
  /** Minutes estimated for its open steps. */
  minutesLeft: number
  /** What finishing this phase earns, if anything. */
  reward?: Reward
  /** The group this phase sits in, if any. */
  parent?: string
  /** Its sub-phases, by id, when it is a group; a group's counts include theirs. */
  subs: string[]
  /** Planned dates; a group without its own spans its sub-phases'. */
  start?: string
  end?: string
  /** Past its end date and not finished. */
  behind: boolean
}

export interface Board {
  id: string
  name: string
  target?: string
  daysLeft?: number
  cover?: string
  /** Rewards for the whole goal; phase rewards sit on their phase. */
  rewards: Reward[]
  phases: Phase[]
  vision: VisionItem[]
  /** Steps done over steps in all phases, 0–1. */
  progress: number
  /** The first unfinished phase without sub-phases, in order. */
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
export function stepsByPhase(data: AppData): Map<string, Block[]> {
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
  const rewards: Reward[] = kids
    .filter((b) => b.type === 'reward')
    .map((b) => ({ id: b.id, title: plainText(b.text).trim(), detail: b.detail, src: b.src, phaseId: b.phaseId }))
  const blocks = kids.filter((b) => b.type === 'phase')
  // One level of groups: a parent that is missing or itself nested makes the phase top-level.
  const tops = blocks.filter((b) => !b.phaseParent || !blocks.some((p) => p.id === b.phaseParent && !p.phaseParent))
  const subsOf = (id: string) => blocks.filter((b) => b.phaseParent === id && !tops.includes(b))
  const own = (b: Block): Phase => {
    const list = steps.get(b.id) ?? []
    const done = list.filter((s) => s.done).length
    return {
      id: b.id,
      name: plainText(b.text).trim(),
      done,
      total: list.length,
      complete: list.length > 0 && done === list.length,
      minutesLeft: list.filter((s) => !s.done).reduce((n, s) => n + (s.minutes ?? 0), 0),
      reward: rewards.find((r) => r.phaseId === b.id),
      subs: [],
      start: b.phaseStart,
      end: b.phaseEnd,
      behind: false,
    }
  }
  const phases: Phase[] = []
  for (const t of tops) {
    const subs = subsOf(t.id).map((s) => ({ ...own(s), parent: t.id }))
    const g = own(t)
    if (subs.length) {
      const ownDone = g.total === 0 || g.complete
      g.subs = subs.map((s) => s.id)
      g.done += subs.reduce((n, s) => n + s.done, 0)
      g.total += subs.reduce((n, s) => n + s.total, 0)
      g.minutesLeft += subs.reduce((n, s) => n + s.minutesLeft, 0)
      g.complete = ownDone && subs.every((s) => s.complete)
      const starts = subs.map((s) => s.start).filter((x): x is string => !!x)
      const ends = subs.map((s) => s.end).filter((x): x is string => !!x)
      g.start ??= starts.sort()[0]
      g.end ??= ends.sort().at(-1)
    }
    phases.push(g, ...subs)
  }
  for (const p of phases) p.behind = !!p.end && p.end < today && !p.complete
  // Leaves carry the work: a group's progress is its sub-phases'.
  const leaves = phases.filter((p) => !p.subs.length)
  const target = g.block.target
  return {
    id: g.id,
    name: g.name,
    target,
    daysLeft: target ? daysBetween(today, target) : undefined,
    cover: g.block.src,
    rewards: rewards.filter((r) => !r.phaseId || !phases.some((p) => p.id === r.phaseId)),
    phases,
    vision: kids.filter((b) => b.vision).map((b) => (b.src ? { id: b.id, src: b.src } : { id: b.id, quote: plainText(b.text).trim() })),
    // Each phase counts the same, so empty later phases keep the ring honest.
    progress: leaves.length ? leaves.reduce((n, p) => n + (p.total ? p.done / p.total : 0), 0) / leaves.length : 0,
    // The first phase not yet finished, in order: an empty one is not started, so work added further on never jumps past it.
    current: leaves.find((p) => !p.complete)?.id,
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
  if (!target) return withinBudget(steps.slice(0, UNDATED_STEPS), goalById(data, goalId)?.block.budget)
  const span = Math.max(1, Math.floor(workingDaysBetween(today, target) / steps.length))
  const cards = steps.map((s, i) => ({ id: s.id, name: s.id, estimate: span, dependsOn: i ? [steps[i - 1].id] : [] }))
  const starts = new Map(planWorkback(cards, target, parseISODate(today)).tasks.map((t) => [t.cardId, t.start]))
  const due = steps.filter((s) => (starts.get(s.id) ?? today) <= weekEnd)
  return withinBudget(due, goalById(data, goalId)?.block.budget)
}

/** Starter phases for a new goal; they only fill blanks the person then edits. */
export const STARTERS = {
  Exam: ['Foundations', 'Practice', 'Mock exams', 'Exam week'],
  Certification: ['Core material', 'Hands-on labs', 'Practice tests', 'Book and sit'],
  Degree: ['Current modules', 'Next modules', 'Final project', 'Graduate'],
  Project: ['Define', 'Milestone 1', 'Milestone 2', 'Launch'],
  'Training plan': ['Base', 'Build', 'Peak', 'Taper and race'],
} as const

/** The id of the block that holds `id` among `blocks`, undefined at the top level or when absent. */
export function parentOf(blocks: Block[], id: string, parent?: string): string | undefined {
  for (const b of blocks) {
    if (b.id === id) return parent
    const hit = b.children?.length ? parentOf(b.children, id, b.id) : undefined
    if (hit !== undefined) return hit
  }
  return undefined
}

/** The goal the week strip shows: the nearest upcoming target, else the first goal with a reward. */
export function activeGoal(data: AppData, today: string): Board | undefined {
  const boards = goals(data)
    .filter((g) => !g.block.achieved && !g.block.paused)
    .flatMap((g) => goalBoard(data, g.id, today) ?? [])
  const dated = boards.filter((b) => b.daysLeft !== undefined && b.daysLeft >= 0).sort((a, b) => a.daysLeft! - b.daysLeft!)
  return dated[0] ?? boards.find((b) => b.rewards.length)
}

/** A CSS url() for a picture address, quoted so no character can end it early. */
export const cssUrl = (src: string) => `url("${src.replace(/["\\\n]/g, encodeURIComponent)}")`

/**
 * Phases a tick just finished: complete now, not before, and one of their steps went from open
 * to done. An unlinked or deleted step never counts, so only real progress celebrates.
 */
export function finishedPhases(before: AppData, after: AppData): { id: string; total: number }[] {
  const was = stepsByPhase(before)
  const out: { id: string; total: number }[] = []
  for (const [id, steps] of stepsByPhase(after)) {
    if (!steps.every((s) => s.done)) continue
    const prior = was.get(id) ?? []
    const wasDone = new Map(prior.map((s) => [s.id, !!s.done]))
    if (prior.length && prior.every((s) => s.done)) continue
    if (steps.some((s) => s.done && wasDone.get(s.id) === false)) out.push({ id, total: steps.length })
  }
  return out
}

/** Steps, in order, whose estimates fit a weekly budget; the first always goes, so a week is never empty. */
function withinBudget(steps: Block[], budget?: number): Block[] {
  if (!budget) return steps
  let used = 0
  return steps.filter((s, i) => {
    const m = s.minutes ?? 0
    if (i > 0 && used + m > budget) return false
    used += m
    return true
  })
}

export interface Forecast {
  /** Estimated minutes left on open steps. */
  remaining: number
  steps: number
  unestimated: number
  budget?: number
  weeksNeeded?: number
  /** Projected finish at the weekly budget, as an ISO date. */
  finish?: string
  onTrack?: boolean
  /** Minutes a week needed to finish by the target. */
  neededPerWeek?: number
}

/** How long a goal's open steps take at its weekly budget, against its target. */
export function goalForecast(data: AppData, goalId: string, today: string): Forecast | undefined {
  const g = goalById(data, goalId)
  if (!g) return undefined
  const open = new Map<string, Block>()
  const take = (b: Block) => {
    if (b.type === 'todo' && !b.done && b.goalId === goalId) open.set(b.id, b)
  }
  for (const d of DAY_KEYS) walk(data.week.days[d], take)
  for (const l of data.lists) walk(l.items, take)
  const list = [...open.values()]
  const remaining = list.reduce((n, b) => n + (b.minutes ?? 0), 0)
  const out: Forecast = { remaining, steps: list.length, unestimated: list.filter((b) => !b.minutes).length }
  const { budget, target } = g.block
  if (budget) {
    out.budget = budget
    out.weeksNeeded = Math.ceil(remaining / budget)
    const t = parseISODate(today)
    out.finish = toISODate(new Date(t.getFullYear(), t.getMonth(), t.getDate() + out.weeksNeeded * 7))
  }
  if (target) {
    const weeks = Math.max(1, Math.floor(daysBetween(today, target) / 7))
    out.neededPerWeek = Math.ceil(remaining / weeks)
    if (out.finish) out.onTrack = out.finish <= target
  }
  return out
}

/** The sum of goal budgets when it is more than the week's free time; undefined when it fits. */
export function budgetsOverRoom(data: AppData): { budgets: number; room: number } | undefined {
  const budgets = goals(data).reduce((n, g) => n + (g.block.budget ?? 0), 0)
  const room = weekRoom(data.week, data.settings)
  return budgets > room ? { budgets, room } : undefined
}

/** A phase by id with its goal's name and the phase after it, for celebration copy. */
export function findPhase(data: AppData, phaseId: string): { name: string; goal: string; next?: string; reward?: string } | undefined {
  for (const g of goals(data)) {
    const phases = (g.block.children ?? []).filter((b) => b.type === 'phase')
    const i = phases.findIndex((p) => p.id === phaseId)
    if (i >= 0) {
      const reward = (g.block.children ?? []).find((b) => b.type === 'reward' && b.phaseId === phaseId)
      // The next stage still to do, by its name, or by number while it has the default name.
      const kids = g.block.children ?? []
      const j = phases.findIndex((p, k) => k > i && !kids.some((c) => c.type === 'phase' && c.phaseParent === p.id))
      const nextName = j >= 0 ? plainText(phases[j].text).trim() : undefined
      const next = nextName === 'New phase' ? `stage ${j + 1}` : nextName
      return { name: plainText(phases[i].text).trim(), goal: g.name, next, reward: reward ? plainText(reward.text).trim() : undefined }
    }
  }
  return undefined
}

/** Where a step lives, enough to edit or move it. */
export interface StepRef {
  block: Block
  loc: Loc
  parentId?: string
  /** A day of this week, or a page's name. */
  where: string
}

/** A phase's steps that can still be edited: this week's days and every page; done ones last. */
export function phaseSteps(data: AppData, phaseId: string): StepRef[] {
  return stepsWhere(data, (b) => b.phaseId === phaseId)
}

/** A goal's steps that sit in no phase: the whole plan of a small goal. */
export function looseSteps(data: AppData, goalId: string): StepRef[] {
  return stepsWhere(data, (b) => b.goalId === goalId && !b.phaseId)
}

function stepsWhere(data: AppData, match: (b: Block) => boolean): StepRef[] {
  const out: StepRef[] = []
  const walkIn = (blocks: Block[] | undefined, loc: Loc, where: string, parentId?: string) => {
    for (const b of blocks ?? []) {
      if (b.type === 'todo' && match(b)) out.push({ block: b, loc, parentId, where })
      walkIn(b.children, loc, where, b.id)
    }
  }
  for (const d of DAY_KEYS) walkIn(data.week.days[d], { kind: 'day', day: d }, d)
  for (const l of data.lists) walkIn(l.items, { kind: 'list', listId: l.id }, l.name)
  return out.sort((a, b) => Number(!!a.block.done) - Number(!!b.block.done))
}

/** A phase's steps finished in earlier weeks, newest week first: read-only history. */
export function pastPhaseSteps(data: AppData, phaseId: string): { id: string; text: string; week: string }[] {
  const out: { id: string; text: string; week: string }[] = []
  const walkIn = (blocks: Block[] | undefined, week: string) => {
    for (const b of blocks ?? []) {
      if (b.type === 'todo' && b.done && b.phaseId === phaseId) out.push({ id: b.id, text: b.text, week })
      walkIn(b.children, week)
    }
  }
  for (const w of [...data.archive].sort((a, b) => (a.start < b.start ? 1 : -1))) for (const d of DAY_KEYS) walkIn(w.days[d], w.start)
  return out
}
