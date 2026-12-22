import type { CSSProperties } from 'react'
import { newBlock, useStore } from '../store'
import { goals } from '../goals'
import { cssUrl, goalBoard } from '../board'
import { toISODate } from '../week'
import { GoalsRoadmap } from './GoalsRoadmap'
import { roadmap as buildRoadmap, windowLabel } from '../roadmap'

/** Every goal as a vision-board tile: cover, why, how far along. Closest to done first. Tap opens its board. */
export function GoalsView({ roadmap }: { roadmap?: boolean }) {
  const data = useStore((s) => s.data)
  const setView = useStore((s) => s.setView)
  const today = toISODate(new Date())
  const all = goals(data)
  const boards = new Map(all.map((g) => [g.id, goalBoard(data, g.id, today)]))
  const steps = (id: string) => {
    const b = boards.get(id)
    return { done: b?.phases.reduce((n, p) => n + p.done, 0) ?? 0, total: b?.phases.reduce((n, p) => n + p.total, 0) ?? 0 }
  }
  // Momentum first: the closest to done lead, so the top row always looks alive.
  const active = all.filter((g) => !g.block.achieved && !g.block.paused).sort((x, y) => (boards.get(y.id)?.progress ?? 0) - (boards.get(x.id)?.progress ?? 0))
  const groups: [string, typeof all, 'active' | 'paused' | 'reached'][] = [
    ['Working on', active, 'active'],
    ['Paused', all.filter((g) => !g.block.achieved && g.block.paused), 'paused'],
    ['Reached', all.filter((g) => g.block.achieved), 'reached'],
  ]
  const moving = active.filter((g) => steps(g.id).done > 0).length
  const near = active.filter((g) => (boards.get(g.id)?.progress ?? 0) >= 0.75).length
  const reached = groups[2][1].length
  const summary = [`${active.length} ${active.length === 1 ? 'goal' : 'goals'} in progress`, moving && `${moving} under way`, near && `${near} nearly there`, reached && `${reached} reached`].filter(Boolean).join(' · ')

  /** A new goal on the first goals page (made if there is none), straight to its board. */
  const addGoal = () => {
    const st = useStore.getState()
    let page = st.data.lists.find((l) => l.goals)
    if (!page) {
      const id = st.addList('Goals', 'doc', { goals: true })
      page = useStore.getState().data.lists.find((l) => l.id === id)
    }
    if (!page) return
    const g = newBlock('goal', 'New goal')
    useStore.getState().addBlock({ kind: 'list', listId: page.id }, g.text, 'goal', undefined, { id: g.id })
    setView({ name: 'goal', goalId: g.id })
  }

  return (
    <div className="view goals-view">
      <header className="goals-head">
        <div>
          <h1>Goals</h1>
          {all.length > 0 && (
            <p className="goals-summary">
              {roadmap ? `${active.length} running${groups[1][1].length ? `, ${groups[1][1].length} paused` : ''} · ${windowLabel(buildRoadmap(data, today))}` : summary}
            </p>
          )}
        </div>
        <div className="goals-actions">
          {all.length > 0 && (
            <div className="gr-switch" role="group" aria-label="Show goals as">
              <button className={roadmap ? undefined : 'active'} aria-pressed={!roadmap} onClick={() => setView({ name: 'goals' })}>
                Tiles
              </button>
              <button className={roadmap ? 'active' : undefined} aria-pressed={!!roadmap} onClick={() => setView({ name: 'goals', roadmap: true })}>
                Roadmap
              </button>
            </div>
          )}
          <button className="primary-btn small" onClick={addGoal}>
            New goal
          </button>
        </div>
      </header>
      {all.length > 0 && roadmap ? (
        <GoalsRoadmap />
      ) : all.length === 0 ? (
        <div className="goals-empty">
          <p>What are you working toward? A certificate, a move, a degree, a race.</p>
          <button className="primary-btn" onClick={addGoal}>
            Add your first goal
          </button>
        </div>
      ) : (
        <>
          {groups.map(([title, list, kind]) =>
            list.length === 0 ? null : (
              <section key={title} className={kind === 'active' ? undefined : 'goals-section'} aria-label={title}>
                {kind !== 'active' && <h2>{title}</h2>}
        <div className="goals-grid">
          {list.map((g) => {
            const b = boards.get(g.id)
            const { done, total } = steps(g.id)
            const reward = b?.rewards.find((r) => r.title && r.title !== 'New reward')
            const pct = Math.round((b?.progress ?? 0) * 100)
            const meta = g.block.achieved
              ? `Reached ${g.block.achieved}`
              : g.block.paused
                ? 'Paused'
                : [b?.daysLeft !== undefined && (b.daysLeft >= 0 ? `${b.daysLeft} days left` : 'Past its date'), total > 0 && `${done} of ${total} steps`].filter(Boolean).join(' · ')
            return (
              <button key={g.id} className={'goal-card' + (b?.cover ? ' has-cover' : '') + (kind === 'reached' ? ' reached' : kind === 'paused' ? ' quiet' : '')} style={{ '--goal': g.hue, ...(b?.cover ? { backgroundImage: cssUrl(b.cover) } : {}) } as CSSProperties} onClick={() => setView({ name: 'goal', goalId: g.id })}>
                {total > 0 && kind === 'active' && <span className="gc-pct">{pct}%</span>}
                <span className="gc-body">
                  <b>{g.name}</b>
                  {g.block.detail ? <span className="gc-why">{g.block.detail}</span> : reward && <span className="gc-why">for {reward.title}</span>}
                  {meta && <span className="gc-meta">{meta}</span>}
                  {total > 0 && (
                    <span className="gc-bar" aria-hidden="true">
                      <span style={{ width: `${pct}%` }} />
                    </span>
                  )}
                </span>
              </button>
            )
          })}
        </div>
              </section>
            ),
          )}
        </>
      )}
    </div>
  )
}
