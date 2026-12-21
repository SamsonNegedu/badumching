import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useStore, newBlock, type Loc } from '../store'
import { cssUrl, daysBetween, goalBoard, goalForecast, parentOf, pastPhaseSteps, phaseSteps, STARTERS, type Board } from '../board'
import { dayCapacity, dayLoad, formatMinutes, stripDuration, totalMinutes } from '../capacity'
import { celebrateGoal } from '../celebration'
import { goalHabits, goalNotes } from '../daily'
import { goalById, goalHue, weekLinks } from '../goals'
import { plainText } from '../text'
import { toISODate } from '../week'
import { PHOTO, optimizeImage } from '../images'
import type { Block, DayKey } from '../types'
import { Cover } from './Cover'
import { useTint } from './useTint'

/**
 * A goal's board: a hero with its name, why and progress; the path as phase cards with the open
 * phase's steps below; the vision board; and a side column with the rewards, this week and the
 * goal's settings.
 */

const DAY_SHORT: Record<DayKey, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', weekend: 'Weekend', notes: 'Notes' }
const PLAN_DAYS: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'weekend']
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const fmtDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const seedOf = (id: string) => [...id].reduce((n, c) => n + c.charCodeAt(0), 0)

/** Ask for a picture, shrink it, hand back a data URL (sync hosts it later). */
function pickPhoto(onPicked: (src: string) => void) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.onchange = async () => {
    const f = input.files?.[0]
    if (f) onPicked(await optimizeImage(f, PHOTO))
  }
  input.click()
}

/** A small menu that opens from a button and closes on a click outside or Escape. */
function Menu({ label, button, className = '', children }: { label: string; button: ReactNode; className?: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('mousedown', down)
      document.removeEventListener('keydown', key)
    }
  }, [open])
  return (
    <div className="gb2-menu" ref={ref}>
      <button className={className} aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {button}
      </button>
      {open && (
        <div className="gb2-menu-pop" role="menu">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}

function Ring({ value }: { value: number }) {
  const r = 38
  const c = 2 * Math.PI * r
  const pct = Math.round(value * 100)
  return (
    <div className="gb2-ring">
      <svg width="88" height="88" viewBox="0 0 88 88" role="img" aria-label={`${pct} percent of steps done`}>
        <circle cx="44" cy="44" r={r} className="gb2-ring-track" />
        <circle cx="44" cy="44" r={r} className="gb2-ring-fill" strokeDasharray={`${c * value} ${c}`} transform="rotate(-90 44 44)" />
      </svg>
      <span>{pct}%</span>
    </div>
  )
}

export function GoalBoardView({ goalId }: { goalId: string }) {
  const data = useStore((s) => s.data)
  const { updateBlock, addBlock, deleteBlock, insertBlocks, setView } = useStore.getState()
  const goal = goalById(data, goalId)
  const today = toISODate(new Date())
  const board = goal ? goalBoard(data, goalId, today) : undefined
  const [open, setOpen] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const tint = useTint(board?.cover)
  const forecast = goal ? goalForecast(data, goalId, today) : undefined

  if (!goal || !board) {
    return (
      <div className="view goal-board">
        <div className="gb-empty">
          <h2>That goal is gone</h2>
          <button className="ghost-btn" onClick={() => setView({ name: 'goals' })}>
            Back to goals
          </button>
        </div>
      </div>
    )
  }

  const loc: Loc = { kind: 'list', listId: goal.pageId }
  const page = data.lists.find((l) => l.id === goal.pageId)
  const goalParent = parentOf(page?.items ?? [], goal.id)
  const setGoal = (patch: Partial<Block>) => updateBlock(loc, goal.id, patch, goalParent)
  const kids = goal.block.children ?? []
  const shown = board.phases.find((p) => p.id === open) ?? board.phases.find((p) => p.id === board.current) ?? board.phases[0]
  const style = { '--goal': goalHue(goal.block), ...(tint ? { '--tint': tint } : {}) } as CSSProperties

  const achieve = () => {
    setGoal({ achieved: today, paused: undefined })
    celebrateGoal(goal.name, board.rewards[0]?.title, seedOf(goal.id))
  }
  /** Swap a phase with its neighbour among phases at the same level (top-level, or inside the same group). */
  const movePhase = (id: string, dir: -1 | 1) => {
    const level = kids.find((b) => b.id === id)?.phaseParent
    const phases = kids.filter((b) => b.type === 'phase' && b.phaseParent === level)
    const i = phases.findIndex((b) => b.id === id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= phases.length) return
    const order = [...phases]
    ;[order[i], order[j]] = [order[j], order[i]]
    let k = 0
    setGoal({ children: kids.map((b) => (b.type === 'phase' && b.phaseParent === level ? order[k++] : b)) })
  }
  /** Deleting a group keeps its sub-phases, moved out to the top level. */
  const removePhase = (id: string) => {
    setGoal({ children: kids.filter((b) => b.id !== id).map((b) => (b.phaseParent === id ? { ...b, phaseParent: undefined } : b)) })
    setOpen(null)
  }
  const large = board.phases.length > 6 || board.phases.some((p) => p.subs.length > 0)
  const starter = (key: keyof typeof STARTERS) => insertBlocks(loc, undefined, STARTERS[key].map((name) => newBlock('phase', esc(name))), goal.id, false)

  const status = goal.block.achieved
    ? { label: `Reached ${fmtDate(goal.block.achieved)}`, tone: 'done' }
    : goal.block.paused
      ? { label: 'Paused', tone: 'quiet' }
      : forecast?.onTrack === false
        ? { label: 'Behind', tone: 'warn' }
        : forecast?.onTrack
          ? { label: 'On track', tone: 'good' }
          : undefined

  return (
    <div className="view goal-board gb2" style={style}>
      <Cover cover={board.cover} pos={goal.block.pos ?? 50} searchHint={goal.name} onCover={(cover) => setGoal({ src: cover })} onPos={(pos) => setGoal({ pos })} onHide={() => setGoal({ src: undefined })} />

      <header className="gb2-hero">
        <div className="gb2-hero-main">
          <button className="gb2-back" onClick={() => setView({ name: 'goals' })}>
            ← Goals
          </button>
          <div className="gb2-chips">
            {status && <span className={'gb2-chip ' + status.tone}>{status.label}</span>}
            {board.target && !goal.block.achieved && (
              <span className="gb2-chip">
                Due {fmtDate(board.target)}
                {board.daysLeft !== undefined && board.daysLeft >= 0 ? ` · ${board.daysLeft} days` : ''}
              </span>
            )}
            {goal.block.budget ? <span className="gb2-chip">{formatMinutes(goal.block.budget)} a week</span> : null}
          </div>
          <h1 className="view-title">
            <input
              key={goal.name}
              className="gb-name"
              aria-label="Goal name"
              defaultValue={goal.name}
              onFocus={(e) => goal.name === 'New goal' && e.currentTarget.select()}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              onBlur={(e) => {
                const v = e.target.value.trim()
                if (v && v !== goal.name) setGoal({ text: esc(v) })
              }}
            />
          </h1>
          <textarea
            id="gb-why"
            rows={1}
            className="gb-why"
            aria-label="Why this matters to you"
            placeholder="Why this matters to you"
            defaultValue={goal.block.detail ?? ''}
            onBlur={(e) => setGoal({ detail: e.target.value.trim() || undefined })}
          />
        </div>
        <div className="gb2-hero-side">
          {board.phases.length > 0 && <Ring value={board.progress} />}
          {goal.block.achieved ? (
            <button className="ghost-btn" onClick={() => setGoal({ achieved: undefined })}>
              Reopen
            </button>
          ) : (
            <button className="primary-btn gb2-reach" onClick={achieve}>
              Mark reached
            </button>
          )}
        </div>
      </header>

      {!goal.block.achieved && !goal.block.paused && board.daysLeft !== undefined && board.daysLeft < 0 && (
        <div className="gb-due" role="status">
          <span>The date passed {Math.abs(board.daysLeft)} days ago. Where does this goal stand?</span>
          <button className="primary-btn small" onClick={achieve}>
            I reached it
          </button>
          <button className="ghost-btn" onClick={() => document.getElementById('gb-target')?.focus()}>
            Pick a new date
          </button>
          <button className="ghost-btn" onClick={() => setGoal({ paused: true })}>
            Pause it
          </button>
        </div>
      )}

      <div className="gb2-grid">
        <div className="gb2-main">
          <section className="gb2-section" aria-labelledby="gb2-path">
            <div className="gb2-section-head">
              <h2 id="gb2-path">The path</h2>
              {board.phases.length > 0 && (
                <button className="link-btn" onClick={() => addBlock(loc, 'New phase', 'phase', goal.id)}>
                  + Add a phase
                </button>
              )}
            </div>
            {board.phases.length > 0 && shown ? (
              <>
                {large ? (
                  <>
                    <Timeline board={board} shown={shown.id} onPick={setOpen} />
                    <div className="gb2-rail-layout">
                      <PathRail board={board} shown={shown.id} onPick={setOpen} />
                      <PhasePanel
                        key={shown.id}
                        board={board}
                        phaseId={shown.id}
                        goalId={goal.id}
                        goalLoc={loc}
                        onMove={(dir) => movePhase(shown.id, dir)}
                        onRemove={() => removePhase(shown.id)}
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <PathCards board={board} shown={shown.id} onPick={setOpen} />
                <PhasePanel
                  key={shown.id}
                  board={board}
                  phaseId={shown.id}
                  goalId={goal.id}
                  goalLoc={loc}
                  onMove={(dir) => movePhase(shown.id, dir)}
                  onRemove={() => removePhase(shown.id)}
                />
                  </>
                )}
              </>
            ) : (
              <div className="gb2-card gb2-empty-path">
                <h3>No phases yet</h3>
                <p>A small goal needs none. For a bigger one, break the way there into stages, or start from a template.</p>
                <div className="gb-tpls">
                  {(Object.keys(STARTERS) as (keyof typeof STARTERS)[]).map((k) => (
                    <button key={k} className="ghost-btn" onClick={() => starter(k)}>
                      {k}
                    </button>
                  ))}
                  <button className="ghost-btn" onClick={() => addBlock(loc, 'New phase', 'phase', goal.id)}>
                    Blank phase
                  </button>
                </div>
              </div>
            )}
          </section>

          <Vision board={board} goalId={goal.id} goalLoc={loc} />
          <Notes goalId={goal.id} />
        </div>

        <aside className="gb2-aside">
          <Rewards board={board} goalId={goal.id} goalLoc={loc} />
          <ThisWeek goalId={goal.id} />
          <section className="gb2-card gb2-facts" aria-label="Goal settings">
            <h2 className="gb2-eyebrow">Goal</h2>
            <label className="gb2-fact">
              <span>Target</span>
              <input id="gb-target" type="date" value={board.target ?? ''} onChange={(e) => setGoal({ target: e.target.value || undefined })} />
            </label>
            <label className="gb2-fact">
              <span>Hours a week</span>
              <input
                key={goal.block.budget ?? 0}
                id="gb-budget"
                type="number"
                min={0}
                max={80}
                step={0.5}
                placeholder="–"
                defaultValue={goal.block.budget ? goal.block.budget / 60 : ''}
                onBlur={(e) => {
                  const h = Number(e.target.value)
                  setGoal({ budget: h > 0 ? Math.round(Math.min(h, 80) * 60) : undefined })
                }}
              />
            </label>
            {!goal.block.achieved && forecast && forecast.steps > 0 && (
              <div className={'gb2-fact' + (forecast.onTrack === false ? ' behind' : '')}>
                <span>Estimated left</span>
                <span>
                  {formatMinutes(forecast.remaining) || 'No time'}
                  {forecast.unestimated ? ` · ${forecast.unestimated} unsized` : ''}
                </span>
              </div>
            )}
            {!goal.block.achieved && forecast?.onTrack === false && board.target && (
              <p className="gb2-hint">
                About {Math.max(1, Math.round(daysBetween(forecast.finish!, board.target) / -7))} weeks past target
                {forecast.neededPerWeek ? `; needs ${formatMinutes(forecast.neededPerWeek)} a week` : ''}.
              </p>
            )}
            {confirmDelete ? (
              <div className="gb2-confirm">
                <p>Delete this goal, its rewards, vision and path? Its steps stay, unlinked.</p>
                <div className="gb2-row">
                  <button className="ghost-btn" onClick={() => setConfirmDelete(false)}>
                    Keep it
                  </button>
                  <button
                    className="primary-btn small danger"
                    onClick={() => {
                      const keep = kids
                        .filter((b) => b.type !== 'reward' && b.type !== 'phase' && !b.vision)
                        .map((b) => (b.goalId === goal.id ? { ...b, goalId: undefined, phaseId: undefined } : b))
                      setGoal({ children: keep })
                      deleteBlock(loc, goal.id, goalParent)
                      setView({ name: 'goals' })
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ) : (
              <div className="gb2-row">
                {!goal.block.achieved && (
                  <button className="ghost-btn" onClick={() => setGoal({ paused: goal.block.paused ? undefined : true })}>
                    {goal.block.paused ? 'Resume' : 'Pause'}
                  </button>
                )}
                <button className="ghost-btn subtle" onClick={() => setConfirmDelete(true)}>
                  Delete
                </button>
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}

/** The open phase: its name, steps (tick, plan onto a day, move, delete), a line to add one, and its reward. */
function PhasePanel({ board, phaseId, goalId, goalLoc, onMove, onRemove }: { board: Board; phaseId: string; goalId: string; goalLoc: Loc; onMove: (dir: -1 | 1) => void; onRemove: () => void }) {
  const data = useStore((s) => s.data)
  const { updateBlock, deleteBlock, addBlock } = useStore.getState()
  const [text, setText] = useState('')
  const phase = board.phases.find((p) => p.id === phaseId)!
  const index = board.phases.findIndex((p) => p.id === phaseId)
  const steps = phaseSteps(data, phaseId)
  const past = pastPhaseSteps(data, phaseId)
  const others = board.phases.filter((p) => p.id !== phaseId && !p.subs.length)

  const add = () => {
    const t = text.trim()
    if (!t) return
    // "Read chapter 4 · 2h" keeps the time as the step's estimate.
    const { text: name, minutes } = stripDuration(t.replace(/\s*·\s*(?=\d)/, ' '))
    addBlock(goalLoc, esc(name || t), 'todo', goalId, { goalId, phaseId, ...(minutes ? { minutes } : {}) })
    setText('')
  }

  // Finishing the phase is celebrated app-wide (PhaseCelebration), with its reward when it has one.
  const tick = (s: (typeof steps)[number]) => updateBlock(s.loc, s.block.id, { done: !s.block.done }, s.parentId)

  return (
    <div className="gb2-card gb2-panel" role="region" aria-label={`${phase.name} steps`}>
      <div className="gb2-panel-head">
        <div>
          <input
            key={phase.name}
            className="gb2-panel-name"
            aria-label="Phase name"
            defaultValue={phase.name}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onBlur={(e) => {
              const v = e.target.value.trim()
              if (v && v !== phase.name) updateBlock(goalLoc, phaseId, { text: esc(v) }, goalId)
              else if (!v) e.target.value = phase.name
            }}
          />
          <div className="gb2-sub">
            {phase.subs.length ? `${phase.subs.length} phases · ` : ''}
            {phase.total ? `${phase.done} of ${phase.total} done` : 'No steps yet'}
            {phase.minutesLeft ? ` · about ${formatMinutes(phase.minutesLeft)} left` : ''}
          </div>
        </div>
        <Menu label="Phase options" className="gb2-icon-btn" button="⋯">
          {(close) => (
            <>
              <button role="menuitem" disabled={index === 0} onClick={() => (onMove(-1), close())}>
                Move earlier
              </button>
              <button role="menuitem" disabled={index === board.phases.length - 1} onClick={() => (onMove(1), close())}>
                Move later
              </button>
              {!phase.reward && (
                <button role="menuitem" onClick={() => (addBlock(goalLoc, 'Reward for this phase', 'reward', goalId, { phaseId }), close())}>
                  Add a reward for this phase
                </button>
              )}
              {!phase.parent && (
                <button role="menuitem" onClick={() => (addBlock(goalLoc, 'New phase', 'phase', goalId, { phaseParent: phaseId }), close())}>
                  Add a phase inside
                </button>
              )}
              {phase.parent ? (
                <button role="menuitem" onClick={() => (updateBlock(goalLoc, phaseId, { phaseParent: undefined }, goalId), close())}>
                  Move out of {board.phases.find((p) => p.id === phase.parent)?.name}
                </button>
              ) : (
                !phase.subs.length &&
                board.phases
                  .filter((p) => !p.parent && p.id !== phaseId)
                  .map((p) => (
                    <button key={p.id} role="menuitem" onClick={() => (updateBlock(goalLoc, phaseId, { phaseParent: p.id }, goalId), close())}>
                      Put inside {p.name}
                    </button>
                  ))
              )}
              <button role="menuitem" className="danger" onClick={() => (onRemove(), close())}>
                Delete phase
              </button>
            </>
          )}
        </Menu>
      </div>

      {phase.reward && (
        <div className={'gb2-phase-reward-row' + (phase.complete ? ' earned' : '')}>
          <span className="gb2-eyebrow">{phase.complete ? 'Earned' : 'Finish this phase for'}</span>
          <input
            key={phase.reward.title}
            aria-label="Phase reward"
            defaultValue={phase.reward.title}
            onBlur={(e) => {
              const v = e.target.value.trim()
              if (v) updateBlock(goalLoc, phase.reward!.id, { text: esc(v) }, goalId)
            }}
          />
          <button className="gb-x" aria-label="Remove phase reward" onClick={() => deleteBlock(goalLoc, phase.reward!.id, goalId)}>
            ×
          </button>
        </div>
      )}

      {steps.length > 0 ? (
        <ul className="gb2-steps">
          {steps.map((s) => (
            <li key={s.block.id} className={s.block.done ? 'done' : ''}>
              <button className={'gb2-check' + (s.block.done ? ' on' : '')} aria-label={s.block.done ? 'Mark not done' : 'Mark done'} onClick={() => tick(s)}>
                {s.block.done && (
                  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                    <path d="M2.5 6.2l2.3 2.3 4.7-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </button>
              <span className="gb2-step-text">{plainText(s.block.text)}</span>
              {!s.block.done && <PlanPill step={s} goalId={goalId} goalLoc={goalLoc} />}
              {s.block.minutes ? <span className="gb2-est">{formatMinutes(s.block.minutes)}</span> : null}
              <Menu label={`Options for ${plainText(s.block.text)}`} className="gb2-icon-btn small" button="⋯">
                {(close) => (
                  <>
                    {others.map((p) => (
                      <button key={p.id} role="menuitem" onClick={() => (updateBlock(s.loc, s.block.id, { phaseId: p.id }, s.parentId), close())}>
                        Move to {p.name}
                      </button>
                    ))}
                    <button role="menuitem" className="danger" onClick={() => (deleteBlock(s.loc, s.block.id, s.parentId), close())}>
                      Delete step
                    </button>
                  </>
                )}
              </Menu>
            </li>
          ))}
        </ul>
      ) : (
        <p className="gb2-quiet">No steps in this phase yet.</p>
      )}
      {past.length > 0 && (
        <details className="gb-pp-past">
          <summary>{past.length} done in earlier weeks</summary>
          <ul>
            {past.map((p) => (
              <li key={p.week + p.id}>
                {plainText(p.text)} <span className="gb2-quiet">· week of {new Date(`${p.week}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <form
        className="gb2-add"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <span aria-hidden="true">+</span>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a step, e.g. “Read chapter 4 · 2h”" aria-label="Add a step to this phase" />
      </form>
    </div>
  )
}

/** Up to six phases with no groups: a row of cards. */
function PathCards({ board, shown, onPick }: { board: Board; shown: string; onPick: (id: string) => void }) {
  return (
    <ol className="gb2-phases">
      {board.phases.map((p, i) => (
        <li key={p.id}>
          <button className={'gb2-phase' + (p.id === shown ? ' open' : '') + (p.id === board.current ? ' now' : '') + (p.complete ? ' done' : '')} aria-pressed={p.id === shown} onClick={() => onPick(p.id)}>
            <span className="gb2-phase-top">
              <span>
                {i + 1}
                {p.id === board.current ? ' · Now' : p.complete ? ' · Done' : ''}
              </span>
              <span>{p.total ? `${p.done} / ${p.total}` : 'No steps'}</span>
            </span>
            <span className="gb2-phase-name">{p.name}</span>
            <span className="gb2-bar" aria-hidden="true">
              <span style={{ width: `${p.total ? (p.done / p.total) * 100 : 0}%` }} />
            </span>
            {p.reward && <span className="gb2-phase-reward">{p.complete ? 'Earned' : 'Unlocks'} {p.reward.title}</span>}
          </button>
        </li>
      ))}
    </ol>
  )
}

/** The whole span at a glance: a clickable segment per top-level phase, and a caption saying where you are and what's left. */
function Timeline({ board, shown, onPick }: { board: Board; shown: string; onPick: (id: string) => void }) {
  const tops = board.phases.filter((p) => !p.parent)
  const here = board.phases.find((p) => p.id === board.current)
  const hereTop = here?.parent ?? here?.id
  const shownTop = board.phases.find((p) => p.id === shown)?.parent ?? shown
  const at = tops.findIndex((p) => p.id === hereTop)
  const done = tops.filter((p) => p.complete).length
  const next = at >= 0 ? tops[at + 1] : undefined
  const hours = Math.round(board.phases.filter((p) => !p.subs.length).reduce((n, p) => n + p.minutesLeft, 0) / 60)
  const group = here?.parent ? tops[at] : undefined
  return (
    <div className="gb2-timeline-wrap">
      <ol className="gb2-timeline" aria-label="Stages">
        {tops.map((p, i) => (
          <li key={p.id}>
            <button
              className={'gb2-tl-seg' + (p.complete ? ' done' : '') + (p.id === hereTop ? ' here' : '') + (p.id === shownTop ? ' open' : '')}
              title={`${i + 1}. ${p.name}${p.complete ? ' · done' : p.total ? ` · ${p.done}/${p.total}` : ''}`}
              aria-label={`${i + 1}. ${p.name}`}
              aria-current={p.id === shownTop ? 'step' : undefined}
              onClick={() => onPick(p.id)}
            >
              <span style={{ '--fill': `${p.complete ? 100 : p.total ? (p.done / p.total) * 100 : 0}%` } as CSSProperties} />
            </button>
          </li>
        ))}
      </ol>
      <p className="gb2-tl-caption">
        {here ? (
          <span>
            <b>
              Stage {at + 1} of {tops.length}
            </b>
            {' · '}
            {group ? `${group.name} › ${here.name}` : here.name}
            {next && <span className="gb2-tl-next"> · then {next.name}</span>}
          </span>
        ) : (
          <b>All {tops.length} stages done</b>
        )}
        <span className="gb2-tl-left">
          {done} done
          {tops.length - done > 0 && ` · ${tops.length - done} to go`}
          {hours > 0 && ` · ~${hours}h estimated`}
          {board.target && ` · due ${fmtDate(board.target)}`}
        </span>
      </p>
    </div>
  )
}

const WINDOW = 6

/** Many phases, or groups of them: a folding list beside the open phase. Finished and later groups fold; the current one opens. */
function PathRail({ board, shown, onPick }: { board: Board; shown: string; onPick: (id: string) => void }) {
  const tops = board.phases.filter((p) => !p.parent)
  const currentGroup = board.phases.find((p) => p.id === board.current)?.parent
  const [unfolded, setUnfolded] = useState<Set<string>>(() => new Set(currentGroup ? [currentGroup] : []))
  const shownGroup = board.phases.find((p) => p.id === shown)?.parent
  const isOpen = (id: string) => unfolded.has(id) || id === shownGroup
  // Long runs show a window around now (or the open phase); the rest fold into "earlier" and "later" rows.
  const [all, setAll] = useState(false)
  const shownTop = shownGroup ?? shown
  const at = Math.max(0, tops.findIndex((t) => t.id === shownTop))
  const from = all || tops.length <= WINDOW + 2 ? 0 : Math.max(0, Math.min(at - 1, tops.length - WINDOW))
  const to = all || tops.length <= WINDOW + 2 ? tops.length : from + WINDOW
  const toggle = (id: string) => setUnfolded((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])))
  const row = (p: Board['phases'][number], sub = false) => (
    <button
      className={'gb2-rail-row' + (sub ? ' sub' : '') + (p.id === shown ? ' open' : '') + (p.id === board.current ? ' now' : '') + (p.complete ? ' done' : '')}
      aria-current={p.id === shown ? 'true' : undefined}
      onClick={() => onPick(p.id)}
    >
      <span className="gb2-rail-dot" aria-hidden="true" />
      <span className="gb2-rail-name">{p.name}</span>
      <span className="gb2-rail-count">{p.id === board.current ? 'Now' : p.total ? `${p.done}/${p.total}` : ''}</span>
    </button>
  )
  return (
    <nav className="gb2-rail" aria-label="Phases">
      <ol>
        {from > 0 && (
          <li>
            <button className="gb2-rail-more" onClick={() => setAll(true)}>
              {tops.slice(0, from).every((t) => t.complete) ? `${from} done` : `${from} earlier`}
            </button>
          </li>
        )}
        {tops.slice(from, to).map((t) =>
          t.subs.length ? (
            <li key={t.id} className="gb2-rail-group">
              <div className={'gb2-rail-head' + (t.id === shown ? ' open' : '') + (t.complete ? ' done' : '')}>
                <button className="gb2-rail-caret" aria-expanded={isOpen(t.id)} aria-label={`${isOpen(t.id) ? 'Fold' : 'Unfold'} ${t.name}`} onClick={() => toggle(t.id)}>
                  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" style={{ transform: isOpen(t.id) ? 'rotate(90deg)' : undefined }}>
                    <path d="M3.5 2l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                <button className="gb2-rail-gname" onClick={() => onPick(t.id)}>
                  <span>{t.name}</span>
                  <span className="gb2-rail-count">{t.complete ? 'Done' : `${t.subs.filter((id) => board.phases.find((p) => p.id === id)?.complete).length} of ${t.subs.length}`}</span>
                </button>
              </div>
              {isOpen(t.id) && (
                <ol>
                  {t.subs.map((id) => {
                    const p = board.phases.find((x) => x.id === id)!
                    return <li key={id}>{row(p, true)}</li>
                  })}
                </ol>
              )}
            </li>
          ) : (
            <li key={t.id}>{row(t)}</li>
          ),
        )}
        {to < tops.length && (
          <li>
            <button className="gb2-rail-more" onClick={() => setAll(true)}>
              {tops.length - to} later
            </button>
          </li>
        )}
        {all && tops.length > WINDOW + 2 && (
          <li>
            <button className="gb2-rail-more" onClick={() => setAll(false)}>
              Show less
            </button>
          </li>
        )}
      </ol>
    </nav>
  )
}

/** "Plan a day": which day of this week a step goes on, with each day's free time beside it. */
function PlanPill({ step, goalId, goalLoc }: { step: ReturnType<typeof phaseSteps>[number]; goalId: string; goalLoc: Loc }) {
  const data = useStore((s) => s.data)
  const { moveBlock, deleteBlock, addBlock } = useStore.getState()
  const day = step.loc.kind === 'day' ? step.loc.day : undefined
  const need = step.block.minutes ?? 0
  const label = day ? `${DAY_SHORT[day]}${step.block.at ? ` ${step.block.at}` : ''}` : 'Plan a day'
  const free = (d: DayKey) => dayCapacity(data.settings, d) - totalMinutes(dayLoad(data.week.days[d] ?? []))

  const moveTo = (target: Loc, parentId?: string) => {
    if (!step.parentId && !parentId) return moveBlock(step.loc, step.block.id, target)
    deleteBlock(step.loc, step.block.id, step.parentId)
    addBlock(target, step.block.text, 'todo', parentId, { ...step.block, id: step.block.id })
  }

  return (
    <Menu label={day ? `Planned for ${label}; change` : 'Plan a day'} className={'gb2-plan' + (day ? ' set' : '')} button={label}>
      {(close) => (
        <>
          {PLAN_DAYS.map((d) => {
            const room = free(d)
            const tight = need > 0 && room < need
            return (
              <button key={d} role="menuitem" className={d === day ? 'current' : ''} onClick={() => (d !== day && moveTo({ kind: 'day', day: d }), close())}>
                <span>{DAY_SHORT[d]}</span>
                <span className={'gb2-free' + (tight || room <= 0 ? ' full' : '')}>{room > 0 ? `${formatMinutes(room)} free` : 'Full'}</span>
              </button>
            )
          })}
          {day && (
            <button role="menuitem" onClick={() => (moveTo(goalLoc, goalId), close())}>
              Not planned
            </button>
          )}
        </>
      )}
    </Menu>
  )
}

/** Rewards for the whole goal, with their pictures. */
function Rewards({ board, goalId, goalLoc }: { board: Board; goalId: string; goalLoc: Loc }) {
  const { updateBlock, addBlock, deleteBlock } = useStore.getState()
  const set = (id: string, patch: Partial<Block>) => updateBlock(goalLoc, id, patch, goalId)
  return (
    <section className="gb2-rewards" aria-label="Rewards">
      {board.rewards.map((r) => (
        <article key={r.id} className="gb2-card gb2-reward">
          <button className={'gb2-reward-pic' + (r.src ? '' : ' empty')} style={r.src ? { backgroundImage: cssUrl(r.src) } : undefined} aria-label={r.src ? 'Change picture' : 'Add a picture'} onClick={() => pickPhoto((src) => set(r.id, { src }))}>
            {!r.src && 'Add a picture'}
          </button>
          <div className="gb2-reward-body">
            <span className="gb2-eyebrow">The reward</span>
            <input key={r.title} aria-label="Reward" className="gb2-reward-title" defaultValue={r.title} onBlur={(e) => e.target.value.trim() && set(r.id, { text: esc(e.target.value.trim()) })} />
            <input key={r.detail} aria-label="Why it matters" className="gb2-reward-detail" placeholder="Why it matters" defaultValue={r.detail ?? ''} onBlur={(e) => set(r.id, { detail: e.target.value.trim() || undefined })} />
          </div>
          <button className="gb-x" aria-label="Remove reward" onClick={() => deleteBlock(goalLoc, r.id, goalId)}>
            ×
          </button>
        </article>
      ))}
      <button className="gb2-add-card" onClick={() => addBlock(goalLoc, 'New reward', 'reward', goalId)}>
        + {board.rewards.length ? 'Another reward' : 'Add a reward for reaching it'}
      </button>
    </section>
  )
}

/** The vision board: pictures and quotes that make the goal feel real. */
function Vision({ board, goalId, goalLoc }: { board: Board; goalId: string; goalLoc: Loc }) {
  const { updateBlock, addBlock, deleteBlock } = useStore.getState()
  const [quote, setQuote] = useState('')
  const addQuote = () => {
    const q = quote.trim()
    if (!q) return
    addBlock(goalLoc, esc(q), 'text', goalId, { vision: true })
    setQuote('')
  }
  return (
    <section className="gb2-section" aria-labelledby="gb2-vision">
      <div className="gb2-section-head">
        <h2 id="gb2-vision">Vision</h2>
        <button className="link-btn" onClick={() => pickPhoto((src) => addBlock(goalLoc, '', 'image', goalId, { src, vision: true }))}>
          + Add a picture
        </button>
      </div>
      {board.vision.length > 0 && (
        <div className="gb2-vision">
          {board.vision.map((v) =>
            v.src ? (
              <figure key={v.id} className="gb2-vision-pic" style={{ backgroundImage: cssUrl(v.src) }}>
                <button className="gb-x" aria-label="Remove picture" onClick={() => deleteBlock(goalLoc, v.id, goalId)}>
                  ×
                </button>
              </figure>
            ) : (
              <blockquote key={v.id} className="gb2-vision-quote">
                <textarea key={v.quote} aria-label="Quote" defaultValue={v.quote} rows={3} onBlur={(e) => (e.target.value.trim() ? updateBlock(goalLoc, v.id, { text: esc(e.target.value.trim()) }, goalId) : deleteBlock(goalLoc, v.id, goalId))} />
              </blockquote>
            ),
          )}
        </div>
      )}
      <form
        className="gb2-add"
        onSubmit={(e) => {
          e.preventDefault()
          addQuote()
        }}
      >
        <span aria-hidden="true">“</span>
        <input value={quote} onChange={(e) => setQuote(e.target.value)} placeholder={board.vision.length ? 'Add a quote or a line that pulls you forward' : 'What does it look like when you get there? Add a line, or a picture above.'} aria-label="Add a quote to the vision board" />
      </form>
    </section>
  )
}

/** This week's steps and habits for the goal, with how much of its weekly time is planned. */
function ThisWeek({ goalId }: { goalId: string }) {
  const data = useStore((s) => s.data)
  const { updateBlock } = useStore.getState()
  const links = weekLinks(data.week, goalId)
  const habits = goalHabits(data, goalId)
  const budget = goalById(data, goalId)?.block.budget
  const planned = links.reduce((n, l) => n + (l.block.minutes ?? 0), 0)
  return (
    <section className="gb2-card" aria-label="This week">
      <div className="gb2-card-head">
        <h2 className="gb2-eyebrow">This week</h2>
        {budget ? (
          <span className="gb2-sub">
            {formatMinutes(planned) || '0m'} of {formatMinutes(budget)}
          </span>
        ) : null}
      </div>
      {links.length ? (
        <ul className="gb2-week">
          {links.map((l) => (
            <li key={l.block.id} className={l.block.done ? 'done' : ''}>
              {l.block.type === 'todo' && (
                <button className={'gb2-check small' + (l.block.done ? ' on' : '')} aria-label={l.block.done ? 'Mark not done' : 'Mark done'} onClick={() => updateBlock({ kind: 'day', day: l.day }, l.block.id, { done: !l.block.done }, l.parentId)} />
              )}
              <span>{plainText(l.block.text)}</span>
              <em>{DAY_SHORT[l.day]}</em>
            </li>
          ))}
        </ul>
      ) : (
        <p className="gb2-quiet">Nothing planned yet. Use “Plan a day” on a step, or ask the assistant to propose this week’s steps.</p>
      )}
      {habits.length > 0 && (
        <ul className="gb2-week habits">
          {habits.map((h) => (
            <li key={h.id}>
              <span>{h.name}</span>
              <em>
                {h.done} of {h.total}
              </em>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Notes({ goalId }: { goalId: string }) {
  const data = useStore((s) => s.data)
  const notes = goalNotes(data, goalId)
  if (!notes.length) return null
  return (
    <section className="gb2-section" aria-labelledby="gb2-notes">
      <div className="gb2-section-head">
        <h2 id="gb2-notes">Notes along the way</h2>
      </div>
      <div className="gb2-card">
        {notes.map((n, i) => (
          <p key={i} className="gb-note">
            <span>{n.date.slice(5)}</span> {n.text}
          </p>
        ))}
      </div>
    </section>
  )
}
