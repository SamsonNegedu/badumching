import { describe, expect, it, vi } from 'vitest'
import type { AppData, DayKey, Week } from './types'

vi.mock('./text', () => {
  const plainText = (html: string) => html.replace(/<[^>]+>/g, '').trim()
  return { plainText, textLength: (h: string) => plainText(h).length, isBlankHtml: (h: string) => plainText(h) === '', looksLikeUrl: () => false, normalizeUrl: (s: string) => s }
})

import { dueReminders } from './reminders'

const days = (over: Partial<Record<DayKey, Week['days']['mon']>> = {}): Week['days'] => ({ mon: [], tue: [], wed: [], thu: [], fri: [], weekend: [], notes: [], ...over })
const data = (over: Partial<AppData['settings']> = {}, checkins?: AppData['checkins']): AppData => ({
  version: 1,
  week: { id: 'w', start: '2026-12-21', days: days({ tue: [{ id: 's', type: 'todo', text: 'Flashcards', goalId: 'g', min: '5 cards' }] }) },
  archive: [],
  lists: [{ id: 'l', name: 'Goals', kind: 'doc', goals: true, items: [{ id: 'g', type: 'goal', text: 'Pass B1', target: '2027-03-01' }] }],
  folders: [],
  routines: [],
  settings: { accent: 'iris', theme: 'system', reminders: true, goalTimes: { tue: '18:30' }, workHours: { start: '09:00', end: '17:30' }, ...over },
  checkins,
})

describe('reminders', () => {
  it('nudges at goal time with the next step, and asks for the check-in', () => {
    const r = dueReminders(data(), new Date(2026, 11, 22, 18, 40))
    expect(r.map((x) => x.key)).toEqual(['goal:2026-12-22', 'checkin:2026-12-22'])
    expect(r[0].body).toBe('Next: Flashcards (or just 5 cards)')
  })
  it('reminds timed to-dos and meetings at their time, even in work hours', () => {
    const d = data()
    d.week.days.tue.push({ id: 'm', type: 'todo', text: 'Standup', at: '10:00', eventId: 'e' }, { id: 'x', type: 'todo', text: 'Done one', at: '10:00', done: true })
    expect(dueReminders(d, new Date(2026, 11, 22, 10, 5))).toEqual([{ key: 'item:2026-12-22:m:10:00', title: 'Standup', body: 'Planned for 10:00' }])
    expect(dueReminders(d, new Date(2026, 11, 22, 9, 59))).toEqual([])
    expect(dueReminders(d, new Date(2026, 11, 22, 10, 15))).toEqual([])
  })
  it('stays quiet in work hours, when off, late, or checked in', () => {
    expect(dueReminders(data(), new Date(2026, 11, 22, 12, 0))).toEqual([])
    expect(dueReminders(data({ reminders: false }), new Date(2026, 11, 22, 18, 40))).toEqual([])
    expect(dueReminders(data({}, { '2026-12-22': { mood: 'ok' } }), new Date(2026, 11, 22, 20, 0))).toEqual([])
  })
})
