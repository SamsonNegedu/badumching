import { useState, type CSSProperties } from 'react'
import { useStore, newBlock, type Loc } from '../store'
import { cssUrl, daysBetween, goalBoard, goalForecast, parentOf, pastPhaseSteps, phaseSteps, STARTERS } from '../board'
import { formatMinutes } from '../capacity'
import { celebrateGoal } from '../celebration'
import { goalHabits, goalNotes } from '../daily'
import { goalById, goalHue, weekLinks } from '../goals'
import { plainText } from '../text'
import { toISODate } from '../week'
import { PHOTO, optimizeImage } from '../images'
import type { Block, DayKey } from '../types'
import { Cover } from './Cover'
import { useTint } from './useTint'

const DAY_SHORT: Record<DayKey, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', weekend: 'Weekend', notes: 'Notes' }
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function GoalBoardView({ goalId }: { goalId: string }) {
  const data = useStore((s) => s.data)
  const [open, setOpen] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const { updateBlock, addBlock, deleteBlock, insertBlocks, setView } = useStore.getState()
  const goal = goalById(data, goalId)
  const today = toISODate(new Date())
  const board = goal ? goalBoard(data, goalId, today) : undefined
  const tint = useTint(board?.cover)
  const habits = goal ? goalHabits(data, goalId) : []
  const notes = goal ? goalNotes(data, goalId) : []
  const forecast = goal ? goalForecast(data, goalId, today) : undefined

  if (!goal || !board) {
    return (
      <div className="view goal-board">
        <div className="gb-empty">
          <h2>That goal is gone</h2>
          <button className="ghost-btn" onClick={() => setView({ name: 'week' })}>Back to the week</button>
        </div>
      </div>
    )
  }

  const loc: Loc = { kind: 'list', listId: goal.pageId }
  const page = data.lists.find((l) => l.id === goal.pageId)
  const goalParent = parentOf(page?.items ?? [], goal.id)
  const setGoal = (patch: Partial<Block>) => updateBlock(loc, goal.id, patch, goalParent)
  const setKid = (id: string, patch: Partial<Block>) => updateBlock(loc, id, patch, goal.id)
  const kids = goal.block.children ?? []
  const rewardBlocks = kids.filter((b) => b.type === 'reward')
  const links = weekLinks(data.week, goal.id)
  const firstReward = board.rewards[0]?.title
  const style = { '--goal': goalHue(goal.block), ...(tint ? { '--tint': tint } : {}) } as CSSProperties
  const compact = !board.phases.length

  const pickImage = (id: string) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.onchange = async () => {
      const f = input.files?.[0]
      if (f) setKid(id, { src: await optimizeImage(f, PHOTO) })
    }
    input.click()
  }
  const achieve = () => {
    setGoal({ achieved: today, paused: undefined })
    const reward = board.rewards[0]?.title
    celebrateGoal(goal.name, reward, [...goal.id].reduce((n, c) => n + c.charCodeAt(0), 0))
  }
  /** Swap a phase with its neighbour among the goal's phases, leaving rewards where they are. */
  const movePhase = (id: string, dir: -1 | 1) => {
    const phases = kids.filter((b) => b.type === 'phase')
    const i = phases.findIndex((b) => b.id === id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= phases.length) return
    const order = [...phases]
    ;[order[i], order[j]] = [order[j], order[i]]
    let k = 0
    setGoal({ children: kids.map((b) => (b.type === 'phase' ? order[k++] : b)) })
  }
  const tick = (b: Block, day: DayKey, parent?: string) => updateBlock({ kind: 'day', day }, b.id, { done: !b.done }, parent)
  const starter = (key: keyof typeof STARTERS) =>
    insertBlocks(loc, undefined, STARTERS[key].map((name) => newBlock('phase', esc(name))), goal.id, false)

  return (
    <div className={'view goal-board' + (compact ? ' compact' : '')} style={style}>
      <Cover
        cover={board.cover}
        pos={goal.block.pos ?? 50}
        searchHint={goal.name}
        onCover={(cover) => setGoal({ src: cover })}
        onPos={(pos) => setGoal({ pos })}
        onHide={() => setGoal({ src: undefined })}
      />
      <header className="gb-head">
        <div>
          <button className="gb-back" onClick={() => setView({ name: 'goals' })}>Goals</button>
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
                if (v && v !== goal.name) setGoal({ text: v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') })
              }}
            />
          </h1>
          <textarea
            id="gb-why"
            rows={2}
            className="gb-why"
            aria-label="Why this matters to you"
            placeholder="Why this matters to you"
            defaultValue={goal.block.detail ?? ''}
            onBlur={(e) => setGoal({ detail: e.target.value.trim() || undefined })}
          />
        </div>
        <div className="gb-count">
          {goal.block.achieved ? (
            <span className="gb-status">Reached {fmtDate(goal.block.achieved)}</span>
          ) : board.daysLeft !== undefined && board.daysLeft >= 0 ? (
            <>
              <span className="gb-num">{board.daysLeft}</span>
              <span>days to go</span>
            </>
          ) : null}
        </div>
      </header>

      <div className="gb-meta">
        {goal.block.paused && <span className="gb-pill">Paused</span>}
        <label className="gb-field">
          <span>Target</span>
          <input id="gb-target" type="date" value={board.target ?? ''} onChange={(e) => setGoal({ target: e.target.value || undefined })} />
        </label>
        <label className="gb-field">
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
          <span className={'gb-forecast' + (forecast.onTrack === false ? ' behind' : '')}>
            {forecast.onTrack === undefined
              ? `${formatMinutes(forecast.remaining) || 'No time'} estimated`
              : forecast.onTrack
                ? 'On track'
                : `About ${Math.max(1, Math.round(daysBetween(forecast.finish!, board.target!) / -7))} weeks past target`}
            {forecast.unestimated ? ` · ${forecast.unestimated} without time` : ''}
            {forecast.onTrack === false && forecast.neededPerWeek ? ` · needs ${formatMinutes(forecast.neededPerWeek)}/week` : ''}
          </span>
        )}
        <span className="gb-actions">
          {confirmDelete ? (
            <>
              <span>Delete this goal, its rewards and path? Its steps stay, unlinked.</span>
              <button className="ghost-btn" onClick={() => setConfirmDelete(false)}>Keep it</button>
              <button
                className="primary-btn small danger"
                onClick={() => {
                  // Rewards and phases go with the goal; its steps stay on the page, unlinked.
                  const keep = kids
                    .filter((b) => b.type !== 'reward' && b.type !== 'phase')
                    .map((b) => (b.goalId === goal.id ? { ...b, goalId: undefined, phaseId: undefined } : b))
                  setGoal({ children: keep })
                  useStore.getState().deleteBlock(loc, goal.id, goalParent)
                  setView({ name: 'goals' })
                }}
              >
                Delete
              </button>
            </>
          ) : goal.block.achieved ? (
            <button className="ghost-btn" onClick={() => setGoal({ achieved: undefined })}>Reopen</button>
          ) : (
            <>
              <button className="ghost-btn" onClick={() => setGoal({ paused: goal.block.paused ? undefined : true })}>
                {goal.block.paused ? 'Resume' : 'Pause'}
              </button>
              <button className="primary-btn small" onClick={achieve}>Mark reached</button>
            </>
          )}
          {!confirmDelete && (
            <button className="ghost-btn subtle" onClick={() => setConfirmDelete(true)}>Delete</button>
          )}
        </span>
      </div>

      {!goal.block.achieved && !goal.block.paused && board.daysLeft !== undefined && board.daysLeft < 0 && (
        <div className="gb-due" role="status">
          <span>The date passed {Math.abs(board.daysLeft)} days ago. Where does this goal stand?</span>
          <button className="primary-btn small" onClick={achieve}>I reached it</button>
          <button className="ghost-btn" onClick={() => document.getElementById('gb-target')?.focus()}>Pick a new date</button>
          <button className="ghost-btn" onClick={() => setGoal({ paused: true })}>Pause it</button>
        </div>
      )}

      <section className="gb-wash">
        <div className="gb-rewards">
          {rewardBlocks.map((r) => (
            <article key={r.id} className={'gb-reward' + (r.src ? '' : ' tint')}>
              <button className="gb-pic" aria-label={r.src ? 'Change picture' : 'Add a picture'} style={r.src ? { backgroundImage: cssUrl(r.src) } : undefined} onClick={() => pickImage(r.id)}>
                {!r.src && 'Add a picture'}
              </button>
              <input key={r.text} aria-label="Reward" className="gb-rt" defaultValue={plainText(r.text)} onBlur={(e) => setKid(r.id, { text: esc(e.target.value.trim()) })} />
              <input key={r.detail} aria-label="Why it matters" className="gb-rd" placeholder="Why it matters" defaultValue={r.detail ?? ''} onBlur={(e) => setKid(r.id, { detail: e.target.value.trim() || undefined })} />
              <button className="gb-x" aria-label="Remove reward" onClick={() => deleteBlock(loc, r.id, goal.id)}>×</button>
            </article>
          ))}
          <button className="gb-add-reward" onClick={() => addBlock(loc, 'New reward', 'reward', goal.id)}>+ Add a reward</button>
        </div>

        {board.phases.length > 0 ? (
          <>
            <div className="gb-label">The path</div>
            <ol className="gb-route">
              {board.phases.map((p) => (
                <li key={p.id} className={p.complete ? 'done' : p.id === board.current ? 'here' : ''} style={{ '--fill': `${p.total ? (p.done / p.total) * 100 : 0}%` } as CSSProperties}>
                  <button
                    className="gb-dot"
                    aria-label={`Open ${p.name}`}
                    aria-expanded={open === p.id}
                    onClick={() => setOpen(open === p.id ? null : p.id)}
                  />
                  <input
                    key={p.name}
                    aria-label="Phase"
                    defaultValue={p.name}
                    onBlur={(e) => {
                      const v = e.target.value.trim()
                      if (v) setKid(p.id, { text: esc(v) })
                      else e.target.value = p.name
                    }}
                  />
                  <button className="gb-prog" onClick={() => setOpen(open === p.id ? null : p.id)} aria-expanded={open === p.id}>
                    {p.done} of {p.total} done
                  </button>
                  {p.id === board.current && <span className="gb-you">You are here</span>}
                </li>
              ))}
            </ol>
            {open && board.phases.some((p) => p.id === open) && (
              <PhasePanel
                key={open}
                phaseId={open}
                name={board.phases.find((p) => p.id === open)!.name}
                goalId={goal.id}
                goalLoc={loc}
                index={board.phases.findIndex((p) => p.id === open)}
                count={board.phases.length}
                onMove={(dir) => movePhase(open, dir)}
                onRemove={() => {
                  deleteBlock(loc, open, goal.id)
                  setOpen(null)
                }}
              />
            )}
            <button className="ghost-btn" onClick={() => addBlock(loc, 'New phase', 'phase', goal.id)}>+ Add a phase</button>
          </>
        ) : (
          <div className="gb-empty">
            <h3>No phases yet</h3>
            <p>A small goal needs none. For a bigger one, break the way there into stages, or start from a template.</p>
            <div className="gb-tpls">
              {(Object.keys(STARTERS) as (keyof typeof STARTERS)[]).map((k) => (
                <button key={k} className="ghost-btn" onClick={() => starter(k)}>{k}</button>
              ))}
              <button className="ghost-btn" onClick={() => addBlock(loc, 'New phase', 'phase', goal.id)}>Blank phase</button>
            </div>
          </div>
        )}
      </section>

      <section className="gb-week">
        <div className="gb-label">This week for this goal</div>
        {links.length ? (
          <ul className="todos">
            {links.map((l) => (
              <li key={l.block.id} className={'gb-step' + (l.block.done ? ' done' : '')}>
                {l.block.type === 'todo' && (
                  <button
                    className={'check' + (l.block.done ? ' on' : '')}
                    aria-label={l.block.done ? 'Mark not done' : 'Mark done'}
                    onClick={() => tick(l.block, l.day, l.parentId)}
                  />
                )}
                <span>
                  {plainText(l.block.text)}
                  <em>
                    {DAY_SHORT[l.day]}
                    {firstReward ? ` · moves you toward: ${firstReward}` : ''}
                  </em>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="gb-quiet">Nothing on the week for this goal yet. Link an item to it, or ask the assistant to propose this week's steps.</p>
        )}
        {habits.length > 0 && (
          <ul className="gb-habits">
            {habits.map((h) => (
              <li key={h.id}>
                <span>{h.name}</span>
                <span className="gb-habit-count">
                  {h.done} of {h.total} this week
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {notes.length > 0 && (
        <section className="gb-notes">
          <div className="gb-label">Notes along the way</div>
          {notes.map((n, i) => (
            <p key={i} className="gb-note">
              <span>{n.date.slice(5)}</span> {n.text}
            </p>
          ))}
        </section>
      )}
    </div>
  )
}

const fmtDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })

const PLAN_TO: [DayKey, string][] = [
  ['mon', 'Monday'],
  ['tue', 'Tuesday'],
  ['wed', 'Wednesday'],
  ['thu', 'Thursday'],
  ['fri', 'Friday'],
  ['weekend', 'Weekend'],
  ['notes', 'Notes'],
]

/** One phase opened: its steps (tick, plan onto a day, remove), a field to add one, and order and delete for the phase. */
function PhasePanel({
  phaseId,
  name,
  goalId,
  goalLoc,
  index,
  count,
  onMove,
  onRemove,
}: {
  phaseId: string
  name: string
  goalId: string
  goalLoc: Loc
  index: number
  count: number
  onMove: (dir: -1 | 1) => void
  onRemove: () => void
}) {
  const data = useStore((s) => s.data)
  const { updateBlock, deleteBlock, addBlock, moveBlock } = useStore.getState()
  const [text, setText] = useState('')
  const steps = phaseSteps(data, phaseId)
  const past = pastPhaseSteps(data, phaseId)
  const others = (goalById(data, goalId)?.block.children ?? []).filter((c) => c.type === 'phase' && c.id !== phaseId)

  const add = () => {
    const t = text.trim()
    if (!t) return
    // A new step waits with its goal on the goals page until it is planned onto a day.
    addBlock(goalLoc, t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), 'todo', goalId, { goalId, phaseId })
    setText('')
  }

  return (
    <div className="gb-phase-panel" role="region" aria-label={`${name} steps`}>
      <div className="gb-pp-head">
        <h3>{name}</h3>
        <button className="ghost-btn" disabled={index === 0} onClick={() => onMove(-1)} aria-label="Move phase earlier">←</button>
        <button className="ghost-btn" disabled={index === count - 1} onClick={() => onMove(1)} aria-label="Move phase later">→</button>
        <button className="ghost-btn subtle" onClick={onRemove}>Delete phase</button>
      </div>
      {steps.length ? (
        <ul className="gb-pp-steps">
          {steps.map((s) => (
            <li key={s.block.id} className={s.block.done ? 'done' : ''}>
              <button
                className="check"
                aria-label={s.block.done ? 'Mark not done' : 'Mark done'}
                onClick={() => updateBlock(s.loc, s.block.id, { done: !s.block.done }, s.parentId)}
              >
                {s.block.done && (
                  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                    <path d="M1.5 5.5L4 8l4.5-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </button>
              <span className="gb-pp-text">{plainText(s.block.text)}</span>
              {!s.block.done && (
                <select
                  className="gb-pp-plan"
                  aria-label={`Plan ${plainText(s.block.text)}`}
                  value={s.loc.kind === 'day' ? s.loc.day : ''}
                  onChange={(e) => {
                    const day = e.target.value as DayKey
                    if (day && !s.parentId) moveBlock(s.loc, s.block.id, { kind: 'day', day })
                    else if (day) {
                      deleteBlock(s.loc, s.block.id, s.parentId)
                      addBlock({ kind: 'day', day }, s.block.text, 'todo', undefined, { ...s.block, id: s.block.id })
                    }
                  }}
                >
                  {s.loc.kind !== 'day' && <option value="">Not planned</option>}
                  {PLAN_TO.map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              )}
              {others.length > 0 && (
                <select
                  className="gb-pp-plan"
                  aria-label={`Move ${plainText(s.block.text)} to another phase`}
                  value=""
                  onChange={(e) => e.target.value && updateBlock(s.loc, s.block.id, { phaseId: e.target.value }, s.parentId)}
                >
                  <option value="">Phase…</option>
                  {others.map((p) => (
                    <option key={p.id} value={p.id}>
                      {plainText(p.text)}
                    </option>
                  ))}
                </select>
              )}
              <button className="gb-x" aria-label={`Delete ${plainText(s.block.text)}`} onClick={() => deleteBlock(s.loc, s.block.id, s.parentId)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="gb-quiet">No steps in this phase yet.</p>
      )}
      {past.length > 0 && (
        <details className="gb-pp-past">
          <summary>{past.length} done in earlier weeks</summary>
          <ul>
            {past.map((p) => (
              <li key={p.week + p.id}>
                {plainText(p.text)} <span className="gb-quiet">· week of {new Date(`${p.week}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <form
        className="gb-pp-add"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a step" aria-label="Add a step to this phase" />
        <button className="ghost-btn" type="submit" disabled={!text.trim()}>
          Add
        </button>
      </form>
    </div>
  )
}
