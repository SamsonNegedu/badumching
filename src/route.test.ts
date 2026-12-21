import { describe, expect, it } from 'vitest'
import type { AppData } from './types'
import { pathToView, viewToPath } from './route'

const data = {
  lists: [{ id: 'p1', name: 'Goals', kind: 'doc', items: [{ id: 'g1', type: 'goal', text: 'B1' }] }],
  archive: [{ id: 'w0', start: '2026-12-14', days: {} }],
} as unknown as AppData

describe('page addresses', () => {
  it('round-trips every view', () => {
    for (const v of [{ name: 'week' }, { name: 'today' }, { name: 'goals' }, { name: 'guide' }, { name: 'goal', goalId: 'g1' }, { name: 'list', listId: 'p1' }, { name: 'archive', weekId: 'w0' }] as const) {
      expect(pathToView(viewToPath(v), data)).toEqual(v)
    }
  })
  it('opens the week at the root, and nothing for what does not exist', () => {
    expect(pathToView('/', data)).toEqual({ name: 'week' })
    expect(pathToView('/page/gone', data)).toBeUndefined()
    expect(pathToView('/goal/p1', data)).toBeUndefined()
    expect(pathToView('/nonsense', data)).toBeUndefined()
  })
})
