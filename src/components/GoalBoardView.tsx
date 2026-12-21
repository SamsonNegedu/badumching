import type { CSSProperties } from 'react'
import { useStore, newBlock, type Loc } from '../store'
import { cssUrl, daysBetween, goalBoard, goalForecast, parentOf, STARTERS } from '../board'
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
          {goal.block.achieved ? (
            <button className="ghost-btn" onClick={() => setGoal({ achieved: undefined })}>Reopen</button>
          ) : (
            <>
              <button className="ghost-btn" onClick={() => setGoal({ paused: goal.block.paused ? undefined : true })}>
                {goal.block.paused ? 'Resume' : 'Pause'}
              </button>
              <button className="primary-btn small" onClick={achieve}>Mark reached</button>
            </>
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
                  <span className="gb-dot" aria-hidden="true" />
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
                  <span className="gb-prog">{p.done} of {p.total} done</span>
                  {p.id === board.current && <span className="gb-you">You are here</span>}
                </li>
              ))}
            </ol>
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
