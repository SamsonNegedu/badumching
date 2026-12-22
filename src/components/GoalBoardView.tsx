import { dueDay, dueTime, formatDue, isOverdue, withDue } from '../due'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useStore, newBlock, plannedFromDue, type Loc } from '../store'
import { cssUrl, daysBetween, goalBoard, goalForecast, looseSteps, parentOf, pastPhaseSteps, phaseSteps, STARTERS, type Board, type Phase, type StepRef } from '../board'
import { dayCapacity, dayLoad, formatMinutes, stripDuration, totalMinutes } from '../capacity'
import { celebrateGoal } from '../celebration'
import { goalHabits, goalNotes } from '../daily'
import { ASK_EVENT } from '../geminiLive'
import { goalById, goalHue, weekLinks } from '../goals'
import { plainText } from '../text'
import { toISODate } from '../week'
import { PHOTO, optimizeImage } from '../images'
import type { Block, DayKey } from '../types'
import { Cover, type CoverHandle } from './Cover'
import { useTint } from './useTint'

/**
 * A goal's board: the name with its why as the subtitle, the way there as one line ending at the
 * reward, what you're doing now beside this week, and the settings as one editable sentence.
 */

const DAY_SHORT: Record<DayKey, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', weekend: 'Weekend', notes: 'Notes' }
const PLAN_DAYS: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'weekend']
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const fmtDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
/** Work left as people say it: minutes and hours up to a day's worth, then rounded hours. */
const amount = (m: number) => (m >= 600 ? `${Math.round(m / 60)} hours` : formatMinutes(m))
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

export function GoalBoardView({ goalId }: { goalId: string }) {
  const data = useStore((s) => s.data)
  const { updateBlock, addBlock, deleteBlock, insertBlocks, setView } = useStore.getState()
  const goal = goalById(data, goalId)
  const today = toISODate(new Date())
  const board = goal ? goalBoard(data, goalId, today) : undefined
  const [open, setOpen] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [stagesOpen, setStagesOpen] = useState(false)
  const [coverOpen, setCoverOpen] = useState(false)
  const [dateOpen, setDateOpen] = useState(false)
  const coverRef = useRef<CoverHandle>(null)
  useEffect(() => {
    const onOpen = (e: Event) => setOpen((e as CustomEvent<string>).detail)
    window.addEventListener('gb3-open', onOpen)
    return () => window.removeEventListener('gb3-open', onOpen)
  }, [])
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

  const now = board.phases.find((p) => p.id === board.current)
  const loose = looseSteps(data, goal.id)
  const hasSteps = loose.length > 0 || board.phases.some((p) => p.total > 0)
  const weekBusy = weekLinks(data.week, goal.id).length > 0 || goalHabits(data, goal.id).length > 0
  const why = goal.block.detail
  const firstReward = board.rewards[0]
  // A goal with nothing in it yet gets the guided start instead of an empty list.
  const fresh = !goal.block.achieved && !goal.block.paused && !hasSteps && board.phases.length === 0
  const budgetInput = (
    <input
      key={goal.block.budget ?? 0}
      id="gb-budget"
      type="number"
      aria-label="Hours a week"
      min={0}
      max={80}
      step={0.5}
      placeholder="a few"
      defaultValue={goal.block.budget ? goal.block.budget / 60 : ''}
      onBlur={(e) => {
        const h = Number(e.target.value)
        setGoal({ budget: h > 0 ? Math.round(Math.min(h, 80) * 60) : undefined })
      }}
    />
  )
  const panel = shown && (
    <PhasePanel key={shown.id} board={board} phaseId={shown.id} goalId={goal.id} goalLoc={loc} onMove={(dir) => movePhase(shown.id, dir)} onRemove={() => removePhase(shown.id)} />
  )
  const nextUp = (() => {
    const leaves = board.phases.filter((p) => !p.subs.length)
    const i = leaves.findIndex((p) => p.id === shown?.id)
    return i >= 0 ? leaves.slice(i + 1).find((p) => !p.complete) : undefined
  })()

  return (
    <div className="view goal-board gb2 gb3" style={style}>
      {/* No blank banner: the cover appears once there's a picture, seeded by the goal's name. */}
      {(board.cover || coverOpen) && (
        <Cover
          ref={coverRef}
          cover={board.cover}
          pos={goal.block.pos ?? 50}
          searchHint={goal.name}
          onCover={(cover) => {
            setGoal({ src: cover })
            if (!cover) setCoverOpen(false)
          }}
          onPos={(pos) => setGoal({ pos })}
          onHide={() => (setGoal({ src: undefined }), setCoverOpen(false))}
        />
      )}

      {/* Same header as the week: title and why sit on the cover, facts on the right. */}
      <header className="view-head week-head gb3-head">
        <div className="view-heading">
          <h1 className="view-title">
            <input
              key={goal.name}
              className="gb-name"
              aria-label="Goal name"
              defaultValue={goal.name}
              autoFocus={fresh && goal.name === 'New goal'}
              onFocus={(e) => goal.name === 'New goal' && e.currentTarget.select()}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              onBlur={(e) => {
                const v = e.target.value.trim()
                if (v && v !== goal.name) setGoal({ text: esc(v) })
              }}
            />
          </h1>
          {/* A fresh goal asks the why in the guided start below; once it has substance, it sits here. */}
          {!fresh && (
            <textarea
              key={why ?? ''}
              id="gb-why"
              aria-label="Why this matters to you"
              rows={1}
              className="week-intention gb3-why"
              placeholder="Why are you doing this?"
              defaultValue={why ?? ''}
              onBlur={(e) => setGoal({ detail: e.target.value.trim() || undefined })}
            />
          )}
        </div>
        <div className="view-tools">
          <button className="view-range gb3-back" onClick={() => setView({ name: 'goals' })}>
            All goals
          </button>
          {status && (
            <span className={'gb2-chip ' + status.tone} title={forecast?.finish && board.target ? `At ${formatMinutes(goal.block.budget ?? 0)} a week you finish around ${fmtDate(forecast.finish)}; due ${fmtDate(board.target)}` : undefined}>
              {status.label}
            </span>
          )}
          <Menu label="Goal options" className="gb3-goal-more" button="⋯">
            {(close) => (
              <>
                {goal.block.achieved ? (
                  <button role="menuitem" onClick={() => (setGoal({ achieved: undefined }), close())}>
                    Reopen goal
                  </button>
                ) : (
                  <>
                    {hasSteps && (
                      <button role="menuitem" onClick={() => (achieve(), close())}>
                        Mark as reached
                      </button>
                    )}
                    <button role="menuitem" onClick={() => (setGoal({ paused: goal.block.paused ? undefined : true }), close())}>
                      {goal.block.paused ? 'Resume goal' : 'Pause goal'}
                      <small>{goal.block.paused ? 'Back on Today and the week' : 'Off Today and the week until you resume'}</small>
                    </button>
                  </>
                )}
                {confirmDelete ? (
                  <div className="gb3-goal-confirm">
                    <span>Delete the goal, its rewards and stages? Its steps stay, unlinked.</span>
                    <div>
                      <button className="ghost-btn" onClick={() => setConfirmDelete(false)}>
                        Keep it
                      </button>
                      <button
                        className="primary-btn small danger"
                        onClick={() => {
                          const keep = kids.filter((b) => b.type !== 'reward' && b.type !== 'phase' && !b.vision).map((b) => (b.goalId === goal.id ? { ...b, goalId: undefined, phaseId: undefined } : b))
                          setGoal({ children: keep })
                          deleteBlock(loc, goal.id, goalParent)
                          setView({ name: 'goals' })
                        }}
                      >
                        Delete goal
                      </button>
                    </div>
                  </div>
                ) : (
                  <button role="menuitem" className="danger gb2-menu-last" onClick={() => setConfirmDelete(true)}>
                    Delete goal…
                  </button>
                )}
              </>
            )}
          </Menu>
          {!board.cover && !coverOpen && (
            <button
              className="view-meta link-btn quiet"
              onClick={() => {
                setCoverOpen(true)
                requestAnimationFrame(() => (useStore.getState().data.settings.unsplashKey ? coverRef.current?.unsplash() : coverRef.current?.upload()))
              }}
            >
              Add a cover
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
          <button className="ghost-btn" onClick={() => setDateOpen(true)}>
            Pick a new date
          </button>
          <button className="ghost-btn" onClick={() => setGoal({ paused: true })}>
            Pause it
          </button>
        </div>
      )}

      {/* Guided setup: after the why, ask for the reward; the first step is asked in Now. */}
      {!fresh && why && !firstReward && (
        <form
          className="gb3-ask"
          onSubmit={(e) => {
            e.preventDefault()
            const v = new FormData(e.currentTarget).get('reward')?.toString().trim()
            if (v) addBlock(loc, esc(v), 'reward', goal.id)
          }}
        >
          <label htmlFor="gb3-reward">What’s waiting at the end?</label>
          <input id="gb3-reward" name="reward" placeholder="A treat, a trip, a quiet weekend…" autoComplete="off" onBlur={(e) => e.currentTarget.form?.requestSubmit()} />
        </form>
      )}

      {(board.phases.length > 0 || loose.length > 0 || firstReward) && (
      <Journey
        board={board}
        steps={loose}
        shown={shown?.id}
        onPick={setOpen}
        onAddPhase={() => addBlock(loc, 'New phase', 'phase', goal.id)}
        onRoadmap={() => setView({ name: 'goal', goalId: goal.id, roadmap: true })}
        destination={firstReward && <Destination board={board} goalId={goal.id} goalLoc={loc} achieved={goal.block.achieved} canReach={hasSteps} onReach={achieve} onReopen={() => setGoal({ achieved: undefined })} />}
      />
      )}

      <div className={'gb3-work' + (fresh && !weekBusy ? ' solo' : '')}>
        <section className="gb3-now" aria-labelledby="gb2-now">
          {fresh ? (
            <>
              <h2 id="gb2-now" className="gb3-h">
                Start here
              </h2>
              <FirstRun name={goal.name} why={why} board={board} goalId={goal.id} goalLoc={loc} setGoal={setGoal} firstReward={firstReward} starter={starter} />
            </>
          ) : (
            <>
          <h2 id="gb2-now" className="gb3-h">
            {/* Named relative to where you are: a stage behind you is looked back on, not ahead to. */}
            {!shown || !now || shown.id === now.id ? 'Now' : board.phases.indexOf(shown) < board.phases.indexOf(now) ? 'Looking back' : 'Looking ahead'}
            {shown && now && shown.id !== now.id && (
              <button className="link-btn" onClick={() => setOpen(null)}>
                Return to now ({stageTitle(board, now)})
              </button>
            )}
          </h2>
          {board.phases.length > 0 && shown ? (
            <>
              {panel}
              {nextUp && (
                <button className="gb3-then" onClick={() => setOpen(nextUp.id)}>
                  Then <b>{stageTitle(board, nextUp)}</b>
                  {nextUp.start && <span>, from {fmtDate(nextUp.start)}</span>}
                </button>
              )}
            </>
          ) : stagesOpen ? (
            <div className="gb2-card gb2-empty-path">
              <h3>Break the way there into stages</h3>
              <p>Start from a template or a blank stage. Your steps so far stay where they are.</p>
              <div className="gb-tpls">
                {(Object.keys(STARTERS) as (keyof typeof STARTERS)[]).map((k) => (
                  <button key={k} className="ghost-btn" onClick={() => starter(k)}>
                    {k}
                  </button>
                ))}
                <button className="ghost-btn" onClick={() => addBlock(loc, 'New phase', 'phase', goal.id)}>
                  Blank stage
                </button>
                <button className="link-btn quiet" onClick={() => setStagesOpen(false)}>
                  Keep it as a list
                </button>
              </div>
            </div>
          ) : (
            <LooseSteps board={board} goalId={goal.id} goalLoc={loc} onStages={() => setStagesOpen(true)} />
          )}
            </>
          )}
        </section>
        <aside className="gb3-side">
          {weekBusy && <ThisWeek goalId={goal.id} />}
          {/* A fresh goal asks its why and finish line in the start card; the vision strip joins once it has begun. */}
          {!fresh && (
            <section className="gb3-side-block" aria-labelledby="gb3-pull">
              <h2 id="gb3-pull" className="gb3-side-h">What pulls you forward</h2>
              <VisionStrip board={board} goalId={goal.id} goalLoc={loc} why={why ? plainText(why) : ''} />
            </section>
          )}
        </aside>
      </div>

      <Notes goalId={goal.id} />

      {/* Settings read as one sentence; each blank is editable in place. */}
      <footer className="gb3-terms">
        <p>
          {fresh ? (
            <>About {budgetInput} hours a week.</>
          ) : (
            <>
              Finish by{' '}
              {board.target || dateOpen ? (
                <input
                  id="gb-target"
                  type="date"
                  aria-label="Target date"
                  autoFocus={dateOpen && !board.target}
                  value={board.target ?? ''}
                  onChange={(e) => setGoal({ target: e.target.value || undefined })}
                  onBlur={() => setDateOpen(false)}
                />
              ) : (
                <button className="gb3-blank" onClick={() => setDateOpen(true)}>
                  pick a date
                </button>
              )}
              , about {budgetInput} hours a week.
            </>
          )}
          {!goal.block.achieved && forecast && forecast.steps > 0 && forecast.remaining > 0 && (
            <span className="gb3-est">
              About {amount(forecast.remaining)} of work left
              {forecast.finish && goal.block.budget ? `; at this pace you finish around ${fmtDate(forecast.finish)}` : ''}
              {forecast.unestimated ? `, not counting ${forecast.unestimated} unsized ${forecast.unestimated === 1 ? 'step' : 'steps'}` : ''}.
            </span>
          )}
          {!goal.block.achieved && forecast?.onTrack === false && board.target && (
            <span className="gb3-behind">
              That lands about {Math.max(1, Math.round(daysBetween(forecast.finish!, board.target) / -7))} weeks late
              {forecast.neededPerWeek ? `; ${formatMinutes(forecast.neededPerWeek)} a week would make it` : ''}.
            </span>
          )}
        </p>
      </footer>
    </div>
  )
}

/**
 * A fresh goal: the three questions worth answering first (why, what's waiting at the end, by
 * when) and ways to start — a first step, a stage template, or the assistant breaking it down.
 */
function FirstRun({ name, why, board, goalId, goalLoc, setGoal, starter, firstReward }: { name: string; why?: string; board: Board; goalId: string; goalLoc: Loc; setGoal: (patch: Partial<Block>) => void; starter: (key: keyof typeof STARTERS) => void; firstReward?: Board['rewards'][number] }) {
  const { addBlock, updateBlock } = useStore.getState()
  const [text, setText] = useState('')
  const askAssistant = () =>
    window.dispatchEvent(new CustomEvent(ASK_EVENT, { detail: `I just created the goal “${name}”. Draft its curriculum and suggest the first few steps.` }))
  const addStep = (t: string) => {
    const trimmed = t.trim()
    if (!trimmed) return
    const { text: stepText, ...rest } = stepFrom(trimmed)
    addBlock(goalLoc, stepText, 'todo', goalId, { goalId, ...rest })
    setText('')
  }
  const saveReward = (raw: string) => {
    const v = raw.trim()
    if (!v) return
    if (firstReward) {
      if (v !== plainText(firstReward.title)) updateBlock(goalLoc, firstReward.id, { text: esc(v) }, goalId)
    } else addBlock(goalLoc, esc(v), 'reward', goalId)
  }
  return (
    <div className="gb3-first">
      <div className="gb3-first-ask">
        <label className="gb3-first-q" htmlFor="gb3-first-why">
          Why does this matter to you?
        </label>
        <textarea
          key={why ?? ''}
          id="gb3-first-why"
          rows={1}
          autoFocus={!why && name !== 'New goal'}
          className="gb3-first-why"
          placeholder="In your own words — the line that pulls you back tomorrow."
          defaultValue={why ?? ''}
          onBlur={(e) => setGoal({ detail: e.target.value.trim() || undefined })}
        />
      </div>

      <div className="gb3-first-row">
        <div className="gb3-first-ask">
          <label className="gb3-first-q" htmlFor="gb3-first-end">
            What’s waiting at the end?
          </label>
          <input
            key={firstReward ? firstReward.title : 'new'}
            id="gb3-first-end"
            placeholder="A treat, a trip, the look on their face…"
            autoComplete="off"
            defaultValue={firstReward ? named(firstReward.title) : ''}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onBlur={(e) => saveReward(e.target.value)}
          />
        </div>
        <div className="gb3-first-ask gb3-first-when">
          <label className="gb3-first-q" htmlFor="gb3-first-when">
            When’s this for?
          </label>
          <input id="gb3-first-when" type="date" value={board.target ?? ''} onChange={(e) => setGoal({ target: e.target.value || undefined })} />
        </div>
      </div>

      <div className="gb3-first-steps">
        <label className="gb3-first-q" htmlFor="gb3-first-step">
          What’s the first thing to do?
        </label>
        <form
          className="gb2-add gb3-first-add"
          onSubmit={(e) => {
            e.preventDefault()
            addStep(text)
          }}
        >
          <span aria-hidden="true">+</span>
          <input id="gb3-first-step" autoFocus={!!why && name !== 'New goal'} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a step — e.g. “Read chapter 4 · 2h”" />
        </form>
        <div className="gb3-suggest">
          <span>Not sure where to begin?</span>
          <button type="button" className="ghost-btn" onClick={askAssistant}>
            Suggest steps with the assistant
          </button>
        </div>
      </div>

      <div className="gb3-first-foot">
        <span>Too big for one list? Start from stages:</span>
        <div className="gb-tpls">
          {(Object.keys(STARTERS) as (keyof typeof STARTERS)[]).map((k) => (
            <button key={k} className="ghost-btn" onClick={() => starter(k)}>
              {k}
            </button>
          ))}
          <button className="ghost-btn" onClick={() => addBlock(goalLoc, 'New phase', 'phase', goalId)}>
            Blank stage
          </button>
        </div>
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
  const label = stageTitle(board, phase)
  const parentPhase = phase.parent ? board.phases.find((p) => p.id === phase.parent) : undefined
  const index = board.phases.findIndex((p) => p.id === phaseId)
  const steps = phaseSteps(data, phaseId)
  const past = pastPhaseSteps(data, phaseId)
  const others = board.phases.filter((p) => p.id !== phaseId && !p.subs.length).map((p) => ({ id: p.id, name: stageTitle(board, p) }))

  const add = () => {
    const t = text.trim()
    if (!t) return
    const { text: name, ...rest } = stepFrom(t)
    addBlock(goalLoc, name, 'todo', goalId, { goalId, phaseId, ...rest })
    setText('')
  }

  // Finishing the phase is celebrated app-wide (PhaseCelebration), with its reward when it has one.

  return (
    <div className="gb2-card gb2-panel" role="region" aria-label={`${label} steps`}>
      {(parentPhase || phase.subs.length > 0) && <SubStages board={board} group={parentPhase ?? phase} openId={phaseId} />}
      <div className="gb2-panel-head">
        <div>
          <input
            key={label}
            className="gb2-panel-name"
            aria-label="Stage name"
            placeholder="Name this stage"
            defaultValue={label}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onBlur={(e) => {
              const v = e.target.value.trim()
              if (v && v !== label && v !== phase.name) updateBlock(goalLoc, phaseId, { text: esc(v) }, goalId)
              else if (!v) e.target.value = label
            }}
          />
          <div className="gb2-sub">
            {phase.subs.length ? `${phase.subs.length} parts, ` : ''}
            {phase.total ? `${phase.done} of ${phase.total} done` : 'No steps yet'}
            {phase.minutesLeft ? `, about ${amount(phase.minutesLeft)} left` : ''}
            <Deadline value={phase.end} behind={phase.behind} label={label} onChange={(v) => updateBlock(goalLoc, phaseId, { phaseEnd: v }, goalId)} />
          </div>
        </div>
        <Menu label="Stage options" className="gb2-icon-btn" button="⋯">
          {(close) => {
            const groups = phase.parent || phase.subs.length ? [] : board.phases.filter((p) => !p.parent && p.id !== phaseId)
            return (
              <>
                <button role="menuitem" onClick={() => (addBlock(goalLoc, 'New phase', 'phase', goalId, phase.parent ? { phaseParent: phase.parent } : {}), close())}>
                  Add a stage after this
                </button>
                {!phase.parent && (
                  <button role="menuitem" onClick={() => (addBlock(goalLoc, 'New phase', 'phase', goalId, { phaseParent: phaseId }), close())}>
                    Split into smaller parts
                  </button>
                )}
                {!phase.reward && (
                  <button role="menuitem" onClick={() => (addBlock(goalLoc, 'Reward for this phase', 'reward', goalId, { phaseId }), close())}>
                    Add a reward for this stage
                  </button>
                )}
                <div className="gb2-menu-sep" role="separator" />
                <div className="gb2-menu-pair">
                  <button role="menuitem" disabled={index === 0} onClick={() => (onMove(-1), close())}>
                    ↑ Earlier
                  </button>
                  <button role="menuitem" disabled={index === board.phases.length - 1} onClick={() => (onMove(1), close())}>
                    ↓ Later
                  </button>
                </div>
                {phase.parent && (
                  <button role="menuitem" onClick={() => (updateBlock(goalLoc, phaseId, { phaseParent: undefined }, goalId), close())}>
                    Move out of {parentPhase ? stageTitle(board, parentPhase) : 'its group'}
                  </button>
                )}
                {groups.length > 0 && (
                  <div className="gb2-menu-scroll" role="group" aria-label="Put inside another stage">
                    <span className="gb2-menu-label">Put inside</span>
                    {groups.map((p) => (
                      <button key={p.id} role="menuitem" onClick={() => (updateBlock(goalLoc, phaseId, { phaseParent: p.id }, goalId), close())}>
                        {stageTitle(board, p)}
                      </button>
                    ))}
                  </div>
                )}
                <button role="menuitem" className="danger gb2-menu-last" onClick={() => (onRemove(), close())}>
                  Delete stage
                </button>
              </>
            )
          }}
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

      {steps.length > 0 ? <StepList steps={steps} goalId={goalId} goalLoc={goalLoc} moveTo={others} /> : <p className="gb2-quiet">No steps in this phase yet.</p>}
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

/** The parts of a group, as chips: where you are inside it, and a way to open any part. */
function SubStages({ board, group, openId }: { board: Board; group: Phase; openId: string }) {
  const parts = group.subs.map((id) => board.phases.find((p) => p.id === id)).filter((p): p is Phase => !!p)
  return (
    <nav className="gb3-parts" aria-label={`Parts of ${stageTitle(board, group)}`}>
      <span className="gb3-parts-group">{stageTitle(board, group)}</span>
      {parts.map((p) => (
        <button key={p.id} className={(p.id === openId ? 'open ' : '') + (p.complete ? 'done ' : '') + (p.id === board.current ? 'now' : '')} aria-current={p.id === openId ? 'true' : undefined} onClick={() => window.dispatchEvent(new CustomEvent('gb3-open', { detail: p.id }))}>
          {stageTitle(board, p)}
          {p.total > 0 && <em>{p.complete ? 'done' : `${p.done}/${p.total}`}</em>}
        </button>
      ))}
    </nav>
  )
}

/** A stage's deadline: a date once set; until then, words that open the date picker. */
function Deadline({ value, behind, label, onChange }: { value?: string; behind: boolean; label: string; onChange: (v?: string) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const open = () => {
    const el = ref.current
    if (!el) return
    try {
      el.showPicker()
    } catch {
      el.focus()
    }
  }
  return (
    <span className={'gb3-due' + (behind ? ' behind' : '') + (value ? '' : ' empty')}>
      {value ? (behind ? 'Was due' : 'Due') : <button type="button" className="gb3-due-add" onClick={open}>Add a deadline</button>}
      <input ref={ref} type="date" aria-label={`${label} deadline`} tabIndex={value ? 0 : -1} value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)} />
    </span>
  )
}

const UNNAMED = 'New phase'

/** A stage's name for display: its own, or "Stage N" (a sub-stage "Stage N.M") while it has the default. */
function stageTitle(board: Board, p: Phase): string {
  if (p.name !== UNNAMED) return p.name
  const tops = board.phases.filter((x) => !x.parent)
  const i = tops.findIndex((x) => x.id === (p.parent ?? p.id))
  if (i < 0) return `Stage ${board.phases.indexOf(p) + 1}`
  if (!p.parent) return `Stage ${i + 1}`
  const j = tops[i].subs.indexOf(p.id)
  return j >= 0 ? `Stage ${i + 1}.${j + 1}` : `Stage ${i + 1}`
}

/**
 * The way there as one line that ends at the reward: done stages filled, the current one lit,
 * the rest faint. Long runs fold into "n more"; any dot opens its stage below.
 */
function Journey({ board, steps, shown, onPick, onAddPhase, onRoadmap, destination }: { board: Board; steps: StepRef[]; shown?: string; onPick: (id: string) => void; onAddPhase: () => void; onRoadmap: () => void; destination: ReactNode }) {
  const [all, setAll] = useState(false)
  const staged = board.phases.filter((p) => !p.parent)
  // A goal without stages draws its steps as the stops, done ones first.
  const byStep = staged.length === 0
  const tops = byStep
    ? [...steps].sort((a, b) => Number(!a.block.done) - Number(!b.block.done)).map((s) => ({ id: s.block.id, name: plainText(s.block.text), complete: !!s.block.done, done: 0, total: 0, minutesLeft: 0, subs: [], behind: false, parent: undefined, reward: undefined }))
    : staged
  const here = byStep ? tops.find((p) => !p.complete) : board.phases.find((p) => p.id === board.current)
  const at = Math.max(0, tops.findIndex((p) => p.id === (here?.parent ?? here?.id)))
  const shownTop = board.phases.find((p) => p.id === shown)?.parent ?? shown
  const keep = (i: number) => all || tops.length <= 9 || i === 0 || i === tops.length - 1 || (i >= at - 1 && i <= at + 3) || tops[i].id === shownTop
  const items: ({ gap: number } | { i: number })[] = []
  tops.forEach((_, i) => {
    if (keep(i)) items.push({ i })
    else {
      const last = items[items.length - 1]
      if (last && 'gap' in last) last.gap++
      else items.push({ gap: 1 })
    }
  })
  // Lit up to where you are, by position on screen: done stages further on don't push it past now.
  const hereItem = items.findIndex((it) => 'i' in it && it.i === at)
  const hereFrac = here?.total ? here.done / here.total : 0
  const allDone = tops.length > 0 && tops.every((p) => p.complete)
  const reached = allDone ? 1 : items.length > 1 && hereItem >= 0 ? (hereItem + hereFrac) / (items.length - 1) : 0

  return (
    <section className="gb3-journey" aria-label="The way there" style={{ '--reached': Math.min(1, reached), '--slots': Math.max(1, items.length - 1) } as CSSProperties}>
      {tops.length > 0 && (
        <ol className="gb3-line">
          {items.map((it, k) =>
            'gap' in it ? (
              <li key={'g' + k} className="gb3-gap">
                <button onClick={() => setAll(true)}>{it.gap} more</button>
              </li>
            ) : (
              (() => {
                const p = tops[it.i]
                const name = stageTitle(board, p)
                const isHere = p.id === (here?.parent ?? here?.id)
                const label = isHere || p.id === shownTop || it.i === at + 1 || it.i === tops.length - 1
                const subs = 'subs' in p ? p.subs.length : 0
                return (
                  <li key={p.id} className={'gb3-stop' + (p.complete ? ' done' : '') + (isHere ? ' here' : '') + (p.id === shownTop ? ' open' : '') + (p.reward ? ' prize' : '')}>
                    <button aria-label={`${byStep ? 'Step' : 'Stage'} ${it.i + 1}: ${name}${p.complete ? ', done' : isHere ? ', next' : ''}`} aria-current={isHere ? 'step' : undefined} onClick={() => !byStep && onPick(p.id)} title={name}>
                      <span className="gb3-dot" />
                      {label && <span className="gb3-stop-name">{name}</span>}
                      {subs > 0 && <span className="gb3-stop-subs" aria-hidden="true">{subs}</span>}
                    </button>
                  </li>
                )
              })()
            ),
          )}
        </ol>
      )}
      {destination}
      <div className="gb3-line-foot">
        <span>
          {byStep ? (tops.length ? `${tops.filter((p) => p.complete).length} of ${tops.length} steps done` : '') : allDone ? `All ${tops.length} stages done` : `On stage ${at + 1} of ${tops.length}`}
          {board.target && `${tops.length ? ', due' : 'Due'} ${fmtDate(board.target)}`}
        </span>
        {all && tops.length > 9 && (
          <button className="link-btn quiet" onClick={() => setAll(false)}>
            Fold the line
          </button>
        )}
        {!byStep && (
          <button className="link-btn quiet" onClick={onAddPhase}>
            Add a stage
          </button>
        )}
        {!byStep && (
          <button className="link-btn quiet" onClick={onRoadmap}>
            Roadmap
          </button>
        )}
      </div>
    </section>
  )
}

/** Steps with a tick, a day to plan them on, an estimate and a menu to move or delete them. */
function StepList({ steps, goalId, goalLoc, moveTo }: { steps: StepRef[]; goalId: string; goalLoc: Loc; moveTo: { id: string; name: string }[] }) {
  const { updateBlock, deleteBlock } = useStore.getState()
  return (
    <ul className="gb2-steps">
    {steps.map((s) => (
      <li key={s.block.id} className={s.block.done ? 'done' : ''}>
        <button className={'gb2-check' + (s.block.done ? ' on' : '')} aria-label={s.block.done ? 'Mark not done' : 'Mark done'} onClick={() => updateBlock(s.loc, s.block.id, { done: !s.block.done }, s.parentId)}>
          {s.block.done && (
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <path d="M2.5 6.2l2.3 2.3 4.7-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </button>
        <span className="gb2-step-text">{plainText(s.block.text)}</span>
        {s.block.due && <span className={'gb3-step-due' + (!s.block.done && isOverdue(s.block.due) ? ' late' : '')}>{formatDue(s.block.due)}</span>}
        {!s.block.done && <PlanPill step={s} goalId={goalId} goalLoc={goalLoc} />}
        {s.block.minutes ? <span className="gb2-est">{formatMinutes(s.block.minutes)}</span> : null}
        <Menu label={`Options for ${plainText(s.block.text)}`} className="gb2-icon-btn small" button="⋯">
          {(close) => (
            <>
              {moveTo.length > 0 && (
                <div className="gb2-menu-scroll" role="group" aria-label="Move to a stage">
                  <span className="gb2-menu-label">Move to</span>
                  {moveTo.map((p) => (
                    <button key={p.id} role="menuitem" onClick={() => (updateBlock(s.loc, s.block.id, { phaseId: p.id }, s.parentId), close())}>
                      {p.name}
                    </button>
                  ))}
                </div>
              )}
              <label className="gb2-menu-date">
                <span>{s.block.due ? 'Date' : 'Set a date'}</span>
                <span className="gb2-menu-when">
                  <input type="date" value={s.block.due ? dueDay(s.block.due) : ''} aria-label={`Date for ${plainText(s.block.text)}`} onChange={(e) => updateBlock(s.loc, s.block.id, { due: withDue(e.target.value, s.block.due ? dueTime(s.block.due) : '') }, s.parentId)} />
                  {s.block.due && <input type="time" value={dueTime(s.block.due)} aria-label={`Time for ${plainText(s.block.text)}`} onChange={(e) => updateBlock(s.loc, s.block.id, { due: withDue(dueDay(s.block.due!), e.target.value) }, s.parentId)} />}
                </span>
              </label>
              <button role="menuitem" className="danger gb2-menu-last" onClick={() => (deleteBlock(s.loc, s.block.id, s.parentId), close())}>
                Delete step
              </button>
            </>
          )}
        </Menu>
      </li>
    ))}
        </ul>
  )
}

/** Turn "Read chapter 4 · 2h" into a step with a 2h estimate. */
function stepFrom(t: string) {
  const { text: name, minutes } = stripDuration(t.replace(/\s*·\s*(?=\d)/, ' '))
  return { text: esc(name || t), ...(minutes ? { minutes } : {}) }
}

/** A goal with no phases: its steps, straight. Stages are one quiet link away. */
function LooseSteps({ board, goalId, goalLoc, onStages }: { board: Board; goalId: string; goalLoc: Loc; onStages: () => void }) {
  const data = useStore((s) => s.data)
  const { addBlock } = useStore.getState()
  const [text, setText] = useState('')
  const steps = looseSteps(data, goalId)
  return (
    <div className="gb2-card gb2-panel" role="region" aria-label="Steps">
      {steps.length > 0 && <StepList steps={steps} goalId={goalId} goalLoc={goalLoc} moveTo={board.phases.filter((p) => !p.subs.length).map((p) => ({ id: p.id, name: stageTitle(board, p) }))} />}
      <form
        className="gb2-add"
        onSubmit={(e) => {
          e.preventDefault()
          const t = text.trim()
          if (!t) return
          const { text: name, ...rest } = stepFrom(t)
          addBlock(goalLoc, name, 'todo', goalId, { goalId, ...rest })
          setText('')
        }}
      >
        <span aria-hidden="true">+</span>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={steps.length ? 'Add a step' : 'What’s the first thing to do? e.g. “Ask her best friend for ring size · 15m”'} aria-label="Add a step" />
      </form>
      <button className="link-btn quiet gb3-stages-link" onClick={onStages}>
        Too big for one list? Break it into stages
      </button>
    </div>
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
    const block = target.kind === 'day' && !parentId ? plannedFromDue(step.block, data.week.start, target.day) : step.block
    addBlock(target, block.text, 'todo', parentId, { ...block, id: block.id })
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

/** A reward still carrying the default name reads as unnamed. */
const named = (title: string) => (title === 'New reward' ? '' : title)

/** The end of the line: the reward, with its picture. Marking the goal reached happens here. */
function Destination({ board, goalId, goalLoc, achieved, canReach, onReach, onReopen }: { board: Board; goalId: string; goalLoc: Loc; achieved?: string; canReach: boolean; onReach: () => void; onReopen: () => void }) {
  const { updateBlock, addBlock, deleteBlock } = useStore.getState()
  const set = (id: string, patch: Partial<Block>) => updateBlock(goalLoc, id, patch, goalId)
  const [r, ...more] = board.rewards
  const ready = board.progress >= 1
  return (
    <div className={'gb3-dest' + (ready || achieved ? ' ready' : '')}>
      <button className={'gb3-gem' + (r?.src ? '' : ' empty')} style={r?.src ? { backgroundImage: cssUrl(r.src) } : undefined} aria-label={r ? (r.src ? 'Change the reward picture' : 'Add a reward picture') : 'Add a reward'} onClick={() => (r ? pickPhoto((src) => set(r.id, { src })) : addBlock(goalLoc, 'New reward', 'reward', goalId))}>
        <span />
      </button>
      {r && (
        <button className="gb-x gb3-dest-x" aria-label="Remove reward" onClick={() => deleteBlock(goalLoc, r.id, goalId)}>
          ×
        </button>
      )}
      <div className="gb3-dest-body">
        {r ? (
          <>
            <textarea key={r.title} rows={1} aria-label="Reward" className="gb3-dest-title" placeholder="Name your reward" defaultValue={named(r.title)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), e.currentTarget.blur())} onBlur={(e) => e.target.value.trim() && set(r.id, { text: esc(e.target.value.trim()) })} />
            {more.map((m) => (
              <span key={m.id} className="gb3-dest-more">
                <input key={m.title} aria-label="Another reward" placeholder="Name it" defaultValue={named(m.title)} onBlur={(e) => (e.target.value.trim() ? set(m.id, { text: esc(e.target.value.trim()) }) : deleteBlock(goalLoc, m.id, goalId))} />
              </span>
            ))}
          </>
        ) : (
          <button className="gb3-dest-title as-btn" onClick={() => addBlock(goalLoc, 'New reward', 'reward', goalId)}>
            What’s waiting at the end?
          </button>
        )}
        {achieved ? (
          <button className="link-btn quiet" onClick={onReopen}>
            Reached {fmtDate(achieved)}. Reopen
          </button>
        ) : ready ? (
          <button className="primary-btn small" onClick={onReach}>
            Mark reached
          </button>
        ) : (
          canReach && (
            <button className="link-btn quiet" onClick={onReach}>
              Reached it early?
            </button>
          )
        )}
      </div>
    </div>
  )
}

/** Pictures and lines that pull you forward: a quiet strip, not a section of its own. */
function VisionStrip({ board, goalId, goalLoc, why }: { board: Board; goalId: string; goalLoc: Loc; why: string }) {
  const { updateBlock, addBlock, deleteBlock } = useStore.getState()
  const [quote, setQuote] = useState('')
  const [ownLine, setOwnLine] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const empty = board.vision.length === 0
  // An empty board offers the goal's why as its first line.
  const suggest = empty && !!why.trim() && !ownLine
  if (suggest) {
    return (
      <div className="gb3-vision-sugg">
        <span className="gb3-vision-src">From your why</span>
        <p>“{why.trim()}”</p>
        <div className="gb3-vision-btns">
          <button className="link-btn" onClick={() => addBlock(goalLoc, esc(why.trim()), 'text', goalId, { vision: true })}>
            Keep it
          </button>
          <button className="link-btn quiet" onClick={() => (setOwnLine(true), requestAnimationFrame(() => inputRef.current?.focus()))}>
            Write my own
          </button>
        </div>
      </div>
    )
  }
  return (
    <div className={'gb3-vision' + (empty ? ' empty' : '')}>
      {empty && <p className="gb3-vision-lead">A line to remember when it gets hard.</p>}
      {board.vision.map((v) =>
        v.src ? (
          <figure key={v.id} className="gb3-vision-pic" style={{ backgroundImage: cssUrl(v.src) }}>
            <button className="gb-x" aria-label="Remove picture" onClick={() => deleteBlock(goalLoc, v.id, goalId)}>
              ×
            </button>
          </figure>
        ) : (
          <blockquote key={v.id} className="gb3-vision-quote">
            <textarea key={v.quote} aria-label="Quote" defaultValue={v.quote} rows={2} onBlur={(e) => (e.target.value.trim() ? updateBlock(goalLoc, v.id, { text: esc(e.target.value.trim()) }, goalId) : deleteBlock(goalLoc, v.id, goalId))} />
          </blockquote>
        ),
      )}
      <form
        className="gb3-vision-add"
        onSubmit={(e) => {
          e.preventDefault()
          const q = quote.trim()
          if (q) addBlock(goalLoc, esc(q), 'text', goalId, { vision: true })
          setQuote('')
        }}
      >
        <input ref={inputRef} value={quote} onChange={(e) => setQuote(e.target.value)} placeholder="Add a line that pulls you forward" aria-label="Add a line to the vision board" />
      </form>
    </div>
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
  if (!links.length && !habits.length) return null
  return (
    <section className="gb3-side-block" aria-labelledby="gb3-week">
      <div className="gb3-side-head">
        <h2 id="gb3-week" className="gb3-side-h">This week</h2>
        {budget ? (
          <span className="gb3-side-meta">
            {formatMinutes(planned) || '0m'} of {formatMinutes(budget)}
          </span>
        ) : null}
      </div>
      {budget ? (
        <span className="gb3-meter" aria-hidden="true">
          <span style={{ width: `${Math.min(100, (planned / budget) * 100)}%` }} />
        </span>
      ) : null}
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
        null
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
