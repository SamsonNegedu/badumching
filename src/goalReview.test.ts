import { describe, expect, it, vi } from 'vitest'
import type { AppData, Block, DayKey, Week } from './types'

vi.mock('./text', () => {
  const plainText = (html: string) => html.replace(/<[^>]+>/g, '').trim()
  return { plainText, textLength: (h: string) => plainText(h).length, isBlankHtml: (h: string) => plainText(h) === '', looksLikeUrl: () => false, normalizeUrl: (s: string) => s }
})

import { goalWeeks, moodSummary, weekNotes } from './goalReview'

const days = (over: Partial<Record<DayKey, Block[]>> = {}): Week['days'] => ({ mon: [], tue: [], wed: [], thu: [], fri: [], weekend: [], notes: [], ...over })
const t = (id: string, extra: Partial<Block>): Block => ({ id, type: 'todo', text: id, done: false, ...extra })
const week: Week = {
  id: 'w0',
  start: '2026-12-14',
  days: days({ mon: [t('a', { goalId: 'b1', done: true, minutes: 50 })], tue: [t('b', { goalId: 'b1' })], notes: [t('c', { goalId: 'b1' })] }),
  checkins: { mon: { mood: 'great' }, tue: { mood: 'rough' }, wed: { mood: 'great' }, thu: { skipped: true } },
}
const data = (): AppData => ({
  version: 1,
  week: { id: 'w1', start: '2026-12-21', days: days() },
  archive: [week],
  lists: [
    { id: 'g', name: 'Goals', kind: 'doc', goals: true, items: [{ id: 'b1', type: 'goal', text: 'B1' }, { id: 'b2', type: 'goal', text: 'Run' }] },
    { id: 'j', name: 'Journal', kind: 'journal', items: [], entries: [
      { id: 'e1', date: '2026-12-15', blocks: [{ id: 'x', type: 'text', text: 'Hard listening' }] },
      { id: 'e2', date: '2026-12-22', blocks: [{ id: 'y', type: 'text', text: 'Not this week' }] },
    ] },
  ],
  folders: [],
  routines: [],
  settings: { accent: 'iris', theme: 'system' },
})

describe('weekly review', () => {
  // AC-11, AC-92
  it('counts done and missed steps per goal and suggests a budget', () => {
    const [b1, run] = goalWeeks(data(), week, '2026-12-21')
    expect(b1).toMatchObject({ name: 'B1', done: 1, missed: 1, minutes: 50, suggest: 60 })
    expect(run).toMatchObject({ done: 0, missed: 0, suggest: undefined })
  })
  // AC-92
  it('summarises moods, ignoring skipped days', () => {
    expect(moodSummary(week)).toBe('2 great, 1 rough')
    expect(moodSummary({ ...week, checkins: undefined })).toBeUndefined()
  })
  // AC-99
  it('collects that week\'s journal lines only', () => {
    expect(weekNotes(data(), week)).toEqual([{ date: '2026-12-15', text: 'Hard listening' }])
  })
})
