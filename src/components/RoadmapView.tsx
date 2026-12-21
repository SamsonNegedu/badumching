import type { CSSProperties } from 'react'
import { useStore, type Loc } from '../store'
import { GanttChart, type ChartSource, type ChartTask } from './GanttView'
import { goalBoard, parentOf, type Board } from '../board'
import { goalById, goalHue } from '../goals'
import { toISODate, parseISODate } from '../week'
import type { Block } from '../types'

/**
 * A goal's whole plan on real dates, drawn by the shared Gantt chart: a bar per dated stage, filled
 * by its progress, groups spanning their stages, today and the target. Undated stages wait below.
 */

type Phase = Board['phases'][number]
const DAY = 86_400_000
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const ms = (iso: string) => parseISODate(iso).getTime()
const iso = (t: number) => toISODate(new Date(t))
/** Even dates for the undated stages without sub-stages, from the day after the last dated one (or today) to the target. */
export function spreadDates(phases: Phase[], today: string, target: string): { id: string; start: string; end: string }[] {
  const leaves = phases.filter((p) => !p.subs.length)
  const todo = leaves.filter((p) => !p.start && !p.end && !p.complete)
  if (!todo.length) return []
  const lastEnd = leaves.map((p) => p.end).filter((x): x is string => !!x).sort().at(-1)
  const from = Math.max(ms(today), lastEnd ? ms(lastEnd) + DAY : 0)
  const to = ms(target)
  if (to <= from) return []
  const span = (to - from) / todo.length
  return todo.map((p, i) => ({
    id: p.id,
    start: iso(from + Math.round((i * span) / DAY) * DAY),
    end: iso(from + Math.max(0, Math.round(((i + 1) * span) / DAY) - 1) * DAY),
  }))
}

export function RoadmapView({ goalId }: { goalId: string }) {
  const data = useStore((s) => s.data)
  const { updateBlock, addBlock, deleteBlock, setView } = useStore.getState()
  const goal = goalById(data, goalId)
  const today = toISODate(new Date())
  const board = goal ? goalBoard(data, goalId, today) : undefined
  if (!goal || !board) {
    return (
      <div className="view roadmap">
        <button className="gb2-back" onClick={() => setView({ name: 'goals' })}>
          ← Goals
        </button>
        <h2>That goal is gone</h2>
      </div>
    )
  }

  const loc: Loc = { kind: 'list', listId: goal.pageId }
  const goalParent = parentOf(data.lists.find((l) => l.id === goal.pageId)?.items ?? [], goal.id)
  const setPhase = (id: string, patch: Partial<Block>) => updateBlock(loc, id, patch, goal.id)
  const setGoal = (patch: Partial<Block>) => updateBlock(loc, goal.id, patch, goalParent)
  const tops = board.phases.filter((p) => !p.parent)
  // One color for the path, and one per group so a semester's courses read together.
  const groups = tops.filter((t) => t.subs.length)
  const hueOf = (p: Phase) => 1 + groups.findIndex((g) => g.id === (p.parent ?? p.id))

  // Dated stages (and groups spanning dated stages) go on the chart, in path order; the rest wait below it.
  const rows: ChartTask[] = board.phases
    .filter((p) => p.start || p.end)
    .map((p) => ({
      id: p.id,
      name: p.name,
      start: (p.start ?? p.end)!,
      end: (p.end ?? p.start)!,
      hue: hueOf(p),
      depth: p.parent ? 1 : 0,
      progress: p.complete ? 1 : p.total ? p.done / p.total : 0,
      state: p.complete ? 'done' : p.behind ? 'behind' : p.id === board.current ? 'now' : undefined,
      locked: p.subs.length > 0 && !kidsById(goal.block.children, p.id)?.phaseStart,
    }))
  const undated = board.phases.filter((p) => !p.start && !p.end && !p.subs.length)
  const spread = board.target ? spreadDates(board.phases, today, board.target) : []
  const lastEnd = board.phases.map((p) => p.end).filter((x): x is string => !!x).sort().at(-1)

  /** Put a stage on the calendar for two weeks, after the last dated one (or from today). */
  const schedule = (id: string) => {
    const from = Math.max(ms(today), lastEnd ? ms(lastEnd) + DAY : 0)
    setPhase(id, { phaseStart: iso(from), phaseEnd: iso(from + 13 * DAY) })
  }
  const source: ChartSource = {
    update: (id, patch) =>
      setPhase(id, {
        ...(patch.name != null ? { text: esc(patch.name) } : {}),
        ...(patch.start ? { phaseStart: patch.start } : {}),
        ...(patch.end ? { phaseEnd: patch.end } : {}),
      }),
    remove: (id) => deleteBlock(loc, id, goal.id),
    noun: 'stage',
  }
  const behind = board.phases.filter((p) => p.behind && !p.subs.length).length

  return (
    <div className="view roadmap" style={{ '--goal': goalHue(goal.block) } as CSSProperties}>
      <button className="gb2-back" onClick={() => setView({ name: 'goal', goalId })}>
        ← {goal.name}
      </button>
      <header className="rm-head">
        <div>
          <h1>Roadmap</h1>
          <p>
            {tops.length} stages · {tops.filter((p) => p.complete).length} done
            {behind > 0 && <span className="rm-behind-note"> · {behind} behind</span>}
          </p>
        </div>
        <label className="rm-target">
          Target
          <input type="date" value={board.target ?? ''} onChange={(ev) => setGoal({ target: ev.currentTarget.value || undefined })} />
        </label>
      </header>

      <GanttChart tasks={rows} source={source} target={board.target} className="progress" empty="No stage has dates yet. Schedule one below, or spread them all up to the target." />

      {undated.length > 0 && (
        <section className="rm-undated">
          <div className="rm-undated-head">
            <h2>Not on the calendar yet</h2>
            {spread.length > 0 ? (
              <button className="ghost-btn" onClick={() => spread.forEach((d) => setPhase(d.id, { phaseStart: d.start, phaseEnd: d.end }))}>
                Spread {spread.length} up to the target
              </button>
            ) : (
              !board.target && <span className="rm-hint">Set a target to spread them out in one go.</span>
            )}
          </div>
          <ul>
            {undated.map((p) => (
              <li key={p.id}>
                <span className="rm-undated-name">
                  {p.parent && <span className="rm-undated-group">{board.phases.find((x) => x.id === p.parent)?.name} › </span>}
                  {p.name}
                </span>
                <button className="link-btn" onClick={() => schedule(p.id)}>
                  Schedule
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <button className="link-btn rm-add" onClick={() => addBlock(loc, 'New stage', 'phase', goal.id)}>
        + Add a stage
      </button>
    </div>
  )
}

const kidsById = (kids: Block[] | undefined, id: string) => kids?.find((b) => b.id === id)
