import { describe, expect, it } from 'vitest'
import type { AppData } from './types'
import { pathToView, viewToPath } from './route'

const data = {
  week: { id: 'w1', start: '2026-12-21', days: {} },
  lists: [
    { id: 'cf1934fa-db1e-43a5-a526-b74efc60afdf', name: 'Gantt', kind: 'gantt', items: [] },
    { id: 'p1', name: 'Goals', kind: 'doc', items: [{ id: 'g1', type: 'goal', text: 'Read 12 books' }] },
  ],
  archive: [{ id: 'w0', start: '2026-12-14', days: {} }],
} as unknown as AppData

describe('page addresses', () => {
  it('round-trips every view', () => {
    for (const v of [{ name: 'week' }, { name: 'today' }, { name: 'goals' }, { name: 'goals', roadmap: true }, { name: 'guide' }, { name: 'goal', goalId: 'g1' }, { name: 'goal', goalId: 'g1', roadmap: true }, { name: 'list', listId: 'p1' }, { name: 'list', listId: 'cf1934fa-db1e-43a5-a526-b74efc60afdf' }, { name: 'archive', weekId: 'w0' }] as const) {
      expect(pathToView(viewToPath(v, data), data)).toEqual(v)
    }
  })
  it('reads as words, and still opens after a rename', () => {
    expect(viewToPath({ name: 'list', listId: 'cf1934fa-db1e-43a5-a526-b74efc60afdf' }, data)).toBe('/page/gantt-cf1934fa')
    expect(viewToPath({ name: 'goal', goalId: 'g1' }, data)).toBe('/goal/read-12-books-g1')
    expect(viewToPath({ name: 'goal', goalId: 'g1', roadmap: true }, data)).toBe('/goal/read-12-books-g1/roadmap')
    expect(viewToPath({ name: 'archive', weekId: 'w0' }, data)).toBe('/week/2026-12-14')
    expect(pathToView('/page/old-name-cf1934fa', data)).toEqual({ name: 'list', listId: 'cf1934fa-db1e-43a5-a526-b74efc60afdf' })
  })
  it('opens the week at the root, and nothing for what does not exist', () => {
    expect(pathToView('/', data)).toEqual({ name: 'week' })
    expect(pathToView('/page/gone', data)).toBeUndefined()
    expect(pathToView('/nonsense', data)).toBeUndefined()
  })
  it('gives Settings and each tab an address', () => {
    expect(viewToPath({ name: 'settings' }, data)).toBe('/settings')
    expect(viewToPath({ name: 'settings', tab: 'schedule' }, data)).toBe('/settings/schedule')
    expect(pathToView('/settings', data)).toEqual({ name: 'settings' })
    expect(pathToView('/settings/general', data)).toEqual({ name: 'settings', tab: 'general' })
    expect(pathToView('/settings/nope', data)).toBeUndefined()
  })
  it('opens a page that stores goals as Goals', () => {
    const withGoals = { ...data, lists: [{ id: 'gp', name: 'Goals', kind: 'doc', goals: true, items: [] }] } as unknown as AppData
    expect(pathToView('/page/goals-gp', withGoals)).toEqual({ name: 'goals' })
  })
})
