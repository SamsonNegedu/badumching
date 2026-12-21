import { describe, expect, it, vi } from 'vitest'
import type { AppData, Block, DayKey, Settings, Week } from './types'

vi.mock('./text', () => {
  const plainText = (html: string) => html.replace(/<[^>]+>/g, '').trim()
  return { plainText, textLength: (h: string) => plainText(h).length, isBlankHtml: (h: string) => plainText(h) === '', looksLikeUrl: () => false, normalizeUrl: (s: string) => s }
})

import { checkinDue, dayKeyOf, dayShare, goalHabits, goalNotes, missedCheckin } from './daily'

const todo = (id: string, extra: Partial<Block> = {}): Block => ({ id, type: 'todo', text: id, done: false, ...extra })
const days = (over: Partial<Record<DayKey, Block[]>> = {}): Week['days'] => ({ mon: [], tue: [], wed: [], thu: [], fri: [], weekend: [], notes: [], ...over })
const settings = (over: Partial<Settings> = {}): Settings => ({ accent: 'iris', theme: 'system', ...over })
const base = (over: Partial<AppData> = {}): AppData => ({
  version: 1,
  week: { id: 'w', start: '2026-12-21', days: days() },
  archive: [],
  lists: [{ id: 'g', name: 'Goals', kind: 'doc', goals: true, items: [{ id: 'b1', type: 'goal', text: 'B1' }] }],
  folders: [],
  routines: [],
  settings: settings(),
  ...over,
})

describe('check-in timing', () => {
  // AC-42
  it('shows after goal time, after work on days without one, never in work hours', () => {
    const s = settings({ workHours: { start: '09:00', end: '17:30' }, goalTimes: { mon: '18:30', tue: '' } })
    expect(checkinDue(s, 'mon', '18:00')).toBe(false)
    expect(checkinDue(s, 'mon', '18:31')).toBe(true)
    expect(checkinDue(s, 'tue', '17:45')).toBe(true)
    expect(checkinDue(s, 'tue', '12:00')).toBe(false)
    expect(checkinDue(settings({ goalTimes: { weekend: '' } }), 'weekend', '18:05')).toBe(true)
  })
  it('knows the column for a date', () => {
    expect(dayKeyOf(new Date(2026, 11, 21))).toBe('mon')
    expect(dayKeyOf(new Date(2026, 11, 27))).toBe('weekend')
  })
})

describe('missed check-in', () => {
  // AC-44
  it('offers yesterday once, and nothing on Monday', () => {
    const planned = () => base({ week: { id: 'w', start: '2026-12-21', days: days({ tue: [todo('t')] }) } })
    expect(missedCheckin(planned(), 'wed')).toBe('tue')
    expect(missedCheckin(base(), 'wed')).toBeUndefined()
    const answered = planned()
    answered.week.checkins = { wed: { mood: 'ok' } }
    expect(missedCheckin(answered, 'wed')).toBeUndefined()
    expect(missedCheckin(base({ week: { id: 'w', start: '2026-12-21', days: days(), checkins: { tue: { skipped: true } } } }), 'wed')).toBeUndefined()
    expect(missedCheckin(base(), 'mon')).toBeUndefined()
  })
})

describe('habits, notes and progress', () => {
  // AC-38
  it('counts a goal routine\'s instances this week', () => {
    const d = base({
      routines: [{ id: 'r', text: 'Flashcards', repeat: 'weekdays', goalId: 'b1' }],
      week: { id: 'w', start: '2026-12-21', days: days({ mon: [todo('1', { routineId: 'r', done: true })], tue: [todo('2', { routineId: 'r' })] }) },
    })
    expect(goalHabits(d, 'b1')).toEqual([{ id: 'r', name: 'Flashcards', done: 1, total: 2 }])
  })
  // AC-97, AC-98
  it('lists notes linked to a goal, newest first', () => {
    const d = base()
    d.lists.push({ id: 'j', name: 'Journal', kind: 'journal', items: [], entries: [
      { id: 'e1', date: '2026-12-20', blocks: [{ id: 'x', type: 'text', text: 'Old', goalId: 'b1' }] },
      { id: 'e2', date: '2026-12-22', blocks: [{ id: 'y', type: 'text', text: 'Bakery chat!', goalId: 'b1' }, { id: 'z', type: 'text', text: 'Other' }] },
    ] })
    expect(goalNotes(d, 'b1')).toEqual([{ date: '2026-12-22', text: 'Bakery chat!' }, { date: '2026-12-20', text: 'Old' }])
  })
  // AC-41
  it('says how much of a goal today moved', () => {
    const d = base({ week: { id: 'w', start: '2026-12-21', days: days({ mon: [todo('a', { goalId: 'b1', minutes: 30, done: true })], tue: [todo('b', { goalId: 'b1', minutes: 90 })] }) } })
    expect(dayShare(d, 'b1', 'mon')).toBe(25)
  })
})
