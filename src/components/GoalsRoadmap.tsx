import { useState, type CSSProperties, type DragEvent, type KeyboardEvent } from 'react'
import { useStore, type Loc } from '../store'
import { parentOf } from '../board'
import type { Goal } from '../goals'
import { clashTitle, moveRank, pushedStages, roadmap, shortDate, WEEKS } from '../roadmap'
import { toISODate } from '../week'

const hours = (m: number) => `${Math.round((m / 60) * 2) / 2}h`

/** Every running goal on one twelve-week timeline, ranked by drag, with the weekly load under it. */
export function GoalsRoadmap() {
  const data = useStore((s) => s.data)
  const setView = useStore((s) => s.setView)
  const updateBlock = useStore((s) => s.updateBlock)
  const setSchedule = useStore((s) => s.setSchedule)
  const [dragging, setDragging] = useState<string>()
  const [fixes, setFixes] = useState(false)
  const today = toISODate(new Date())
  const r = roadmap(data, today)
  const { clash } = r
  // The goal-time line sits a little over halfway, as in the mock; a busier week raises the scale.
  const top = Math.max((r.budget * 12) / 7, ...r.load.map((w) => w.minutes), 60)

  const loc = (g: Goal): Loc => ({ kind: 'list', listId: g.pageId })
  const rank = (id: string, to: number) => setSchedule({ goalRank: moveRank(useStore.getState().data, id, to) })
  const onKey = (e: KeyboardEvent, id: string, i: number) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    rank(id, i + (e.key === 'ArrowUp' ? -1 : 1))
  }
  const drop = (e: DragEvent, i: number) => {
    e.preventDefault()
    if (dragging) rank(dragging, i)
    setDragging(undefined)
  }

  const push = () => {
    if (!clash?.push) return
    const { goal, phaseId, weeks } = clash.push
    for (const { id, ...dates } of pushedStages(goal, phaseId, weeks)) updateBlock(loc(goal), id, dates, goal.id)
  }
  const pause = () => {
    const g = clash?.pause
    if (!g) return
    const page = data.lists.find((l) => l.id === g.pageId)
    updateBlock(loc(g), g.id, { paused: true }, parentOf(page?.items ?? [], g.id))
  }

  if (!r.rows.length) return <p className="gr-empty">No goals running yet.</p>

  return (
    <>
      {clash && (
        <section className={'gr-clash' + (fixes ? ' open' : '')} aria-label="Too much planned">
          <div className="gr-clash-text">
            <strong className="gr-long">{clashTitle(clash)}</strong>
            <strong className="gr-short">
              {shortDate(clash.start)} – {shortDate(clash.end)}: {hours(clash.peak)} a week, {hours(clash.budget)} free
            </strong>
            <p>{clash.says}</p>
          </div>
          <button className="gr-see" aria-expanded={fixes} onClick={() => setFixes(true)}>
            See fixes
          </button>
          <div className="gr-fixes">
            {clash.push && (
              <button onClick={push}>
                Push {clash.push.goal.name} “{clash.push.stage}” {clash.push.weeks} {clash.push.weeks === 1 ? 'week' : 'weeks'}
              </button>
            )}
            {clash.pause && <button onClick={pause}>Pause {clash.pause.name}</button>}
            <button onClick={() => setSchedule({ goalWeekHours: clash.hours })}>Add goal time</button>
          </div>
        </section>
      )}

      <div className="gr-card gr-desk">
        <div className="gr-inner" style={{ '--weeks': WEEKS, '--today': `${r.today * 100}%` } as CSSProperties}>
          <div className="gr-row gr-head">
            <span className="gr-hint">Drag to rank · top goes first on Today</span>
            <div className="gr-weeks">
              {r.weeks.map((w) => (
                <span key={w.start} className={w.current ? 'current' : undefined}>
                  {w.label}
                </span>
              ))}
            </div>
          </div>

          {r.rows.map((row, i) => (
            <div
              key={row.goal.id}
              className={'gr-row gr-goal' + (row.paused ? ' paused' : '') + (dragging === row.goal.id ? ' dragging' : '')}
              style={{ '--goal': row.goal.hue } as CSSProperties}
              onDragOver={(e) => dragging && e.preventDefault()}
              onDrop={(e) => drop(e, i)}
            >
              <div className="gr-name">
                <button
                  className="gr-grip"
                  draggable
                  aria-label={`Move ${row.goal.name}; arrow keys change its rank`}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'move'
                    setDragging(row.goal.id)
                  }}
                  onDragEnd={() => setDragging(undefined)}
                  onKeyDown={(e) => onKey(e, row.goal.id, i)}
                >
                  <svg width="14" height="20" viewBox="0 0 14 20" aria-hidden="true">
                    <g fill="currentColor">
                      <circle cx="4" cy="4" r="1.6" />
                      <circle cx="10" cy="4" r="1.6" />
                      <circle cx="4" cy="10" r="1.6" />
                      <circle cx="10" cy="10" r="1.6" />
                      <circle cx="4" cy="16" r="1.6" />
                      <circle cx="10" cy="16" r="1.6" />
                    </g>
                  </svg>
                </button>
                <span className="gr-rank">{row.rank ?? '–'}</span>
                <button className="gr-title" onClick={() => setView({ name: 'goal', goalId: row.goal.id })}>
                  <b>{row.goal.name}</b>
                  <span>{row.meta}</span>
                </button>
              </div>
              <div className="gr-lane">
                <div className="gr-today" aria-hidden="true" />
                {row.stages.map((s) => (
                  <div key={s.id} className="gr-stage" style={{ left: `calc(${s.left * 100}% + 2px)`, width: `calc(${s.width * 100}% - 4px)` }} title={`${s.name} · ${Math.round(s.done * 100)}% done`}>
                    <div className="gr-fill" style={{ width: `${s.done * 100}%` }} />
                    <span>{s.name}</span>
                  </div>
                ))}
                {row.target !== undefined && <div className="gr-target" style={{ left: `${row.target * 100}%` }} aria-label={`Target ${row.goal.block.target}`} />}
              </div>
            </div>
          ))}

          <div className="gr-row gr-loadrow">
            <div>
              <div className="gr-load-title">Load</div>
              <div className="gr-hint">Hours needed vs {hours(r.budget)} goal time</div>
            </div>
            <div className="gr-load">
              <div className="gr-line" style={{ bottom: `${(r.budget / top) * 100}%` }} aria-hidden="true" />
              {r.load.map((w) => (
                <div key={w.start} className={'gr-bar' + (w.over ? ' over' : '') + (w.past ? ' past' : '')}>
                  <div style={{ height: `${(w.minutes / top) * 100}%` }}>
                    <span>{w.minutes ? hours(w.minutes) : ''}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="gr-phone">
        <div className="gr-hint">This week · {shortDate(r.weeks.find((w) => w.current)?.start ?? r.from)}</div>
        {r.rows.map((row) => (
          <button key={row.goal.id} className={'gr-pcard' + (row.paused ? ' paused' : '')} style={{ '--goal': row.goal.hue } as CSSProperties} onClick={() => setView({ name: 'goal', goalId: row.goal.id })}>
            <span className="gr-pcard-top">
              <span className="gr-rank">{row.rank ?? '–'}</span>
              <b>{row.goal.name}</b>
              <span className="gr-hint">{row.thisWeek ? hours(row.thisWeek) : ''}</span>
            </span>
            {row.stages.length > 0 && (
              <span className="gr-strip" aria-hidden="true">
                {row.stages.map((s) => (
                  <span key={s.id} className={s.id === row.current ? 'on' : undefined} style={{ flex: s.width }} />
                ))}
              </span>
            )}
            <span className="gr-hint">{row.now}</span>
          </button>
        ))}
      </div>

      <p className="gr-legend">Diamond = target date. Line = today. Filled part of a bar = steps done. Steps without an estimate count as 30m.</p>
    </>
  )
}
