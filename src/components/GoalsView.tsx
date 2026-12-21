import type { CSSProperties } from 'react'
import { newBlock, useStore } from '../store'
import { goals } from '../goals'
import { cssUrl, goalBoard } from '../board'
import { toISODate } from '../week'

/** Every goal in one place: cover, first reward, days left, how far along its path. Tap opens its board. */
export function GoalsView() {
  const data = useStore((s) => s.data)
  const setView = useStore((s) => s.setView)
  const today = toISODate(new Date())
  const all = goals(data)
  const groups: [string, typeof all, 'active' | 'paused' | 'reached'][] = [
    ['Working on', all.filter((g) => !g.block.achieved && !g.block.paused), 'active'],
    ['Paused', all.filter((g) => !g.block.achieved && g.block.paused), 'paused'],
    ['Reached', all.filter((g) => g.block.achieved), 'reached'],
  ]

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
        <h1>Goals</h1>
        <button className="primary-btn small" onClick={addGoal}>
          New goal
        </button>
      </header>
      {all.length === 0 ? (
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
            const b = goalBoard(data, g.id, today)
            const done = b?.phases.reduce((n, p) => n + p.done, 0) ?? 0
            const total = b?.phases.reduce((n, p) => n + p.total, 0) ?? 0
            const reward = b?.rewards[0]
            return (
              <button key={g.id} className={'goal-card' + (kind === 'reached' ? ' reached' : kind === 'paused' ? ' quiet' : '')} style={{ '--goal': g.hue } as CSSProperties} onClick={() => setView({ name: 'goal', goalId: g.id })}>
                <span className="gc-cover" style={b?.cover ? { backgroundImage: cssUrl(b.cover) } : undefined} aria-hidden="true" />
                <span className="gc-body">
                  <b>{g.name}</b>
                  <span className="gc-reward">{reward ? `for ${reward.title}` : 'Add a reward'}</span>
                  <span className="gc-meta">
                    {g.block.achieved ? `Reached ${g.block.achieved}` : g.block.paused ? 'Paused' : null}
                    {!g.block.achieved && !g.block.paused && b?.daysLeft !== undefined && (b.daysLeft >= 0 ? `${b.daysLeft} days left` : 'Past its date')}
                    {!g.block.achieved && !g.block.paused && b?.daysLeft !== undefined && total > 0 && ' · '}
                    {!g.block.achieved && !g.block.paused && total > 0 && `${done} of ${total} steps`}
                  </span>
                  {total > 0 && (
                    <span className="gc-bar" aria-hidden="true">
                      <span style={{ width: `${Math.round((done / total) * 100)}%` }} />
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
