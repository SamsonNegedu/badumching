import { describe, expect, it, vi } from 'vitest'
import type { AppData, Block, DayKey, Settings, Week } from './types'

vi.mock('./text', () => {
  const plainText = (html: string) => html.replace(/<[^>]+>/g, '').trim()
  return { plainText, textLength: (h: string) => plainText(h).length, isBlankHtml: (h: string) => plainText(h) === '', looksLikeUrl: () => false, normalizeUrl: (s: string) => s }
})

import { dayCapacity, nextDayWithRoom } from './capacity'
import { goalForecast, weekSteps, budgetsOverRoom } from './board'
import { goalTimeOn, inWorkHours } from './schedule'

const todo = (id: string, extra: Partial<Block> = {}): Block => ({ id, type: 'todo', text: id, done: false, ...extra })
const days = (over: Partial<Record<DayKey, Block[]>> = {}): Week['days'] => ({ mon: [], tue: [], wed: [], thu: [], fri: [], weekend: [], notes: [], ...over })
const settings = (over: Partial<Settings> = {}): Settings => ({ accent: 'iris', theme: 'system', ...over })

function data(goal: Partial<Block> = {}, over: Partial<AppData> = {}): AppData {
  return {
    version: 1,
    week: { id: 'w', start: '2026-12-21', days: days() },
    archive: [],
    lists: [{ id: 'g', name: 'Goals', kind: 'doc', goals: true, items: [{ id: 'b1', type: 'goal', text: 'B1', children: [todo('a', { goalId: 'b1', minutes: 120 }), todo('b', { goalId: 'b1', minutes: 180 }), todo('c', { goalId: 'b1' }), todo('d', { goalId: 'b1', minutes: 60, done: true })], ...goal }] }],
    folders: [],
    routines: [],
    settings: settings(),
    ...over,
  }
}

describe('day capacity', () => {
  // AC-73
  it('uses weekday hours on weekdays and weekend hours on the weekend', () => {
    const s = settings({ dayHours: 6, weekendHours: 3 })
    expect(dayCapacity(s, 'mon')).toBe(360)
    expect(dayCapacity(s, 'weekend')).toBe(180)
    expect(dayCapacity(settings(), 'weekend')).toBe(480)
  })
  // AC-74
  it('suggests the next day from a given one that still has room', () => {
    const week: Week = { id: 'w', start: '2026-12-21', days: days({ tue: [todo('x', { minutes: 400 })], wed: [todo('y', { minutes: 100 })] }) }
    const s = settings({ dayHours: 7 })
    expect(nextDayWithRoom(week, s, 'tue', 90)).toBe('wed')
    expect(nextDayWithRoom(week, s, 'tue', 400)).toBe('thu')
    expect(nextDayWithRoom(week, settings({ dayHours: 1, weekendHours: 1 }), 'mon', 120)).toBeUndefined()
  })
})

describe('goal forecast', () => {
  // AC-70
  it('totals open estimates and counts steps without time', () => {
    const f = goalForecast(data(), 'b1', '2026-12-21')!
    expect([f.remaining, f.steps, f.unestimated]).toEqual([300, 3, 1])
  })
  // AC-71, AC-72
  it('projects a finish from the weekly budget and says if it beats the target', () => {
    const f = goalForecast(data({ budget: 60, target: '2027-01-11' }), 'b1', '2026-12-21')!
    expect(f.weeksNeeded).toBe(5)
    expect(f.finish).toBe('2027-01-25')
    expect(f.onTrack).toBe(false)
    expect(f.neededPerWeek).toBe(100)
    const ok = goalForecast(data({ budget: 300, target: '2027-01-11' }), 'b1', '2026-12-21')!
    expect(ok.onTrack).toBe(true)
  })
  it('makes no projection without a budget', () => {
    const f = goalForecast(data({ target: '2027-01-11' }), 'b1', '2026-12-21')!
    expect(f.finish).toBeUndefined()
    expect(f.neededPerWeek).toBe(100)
  })
})

describe('budgets and spread', () => {
  // AC-75
  it('keeps the week proposal within the weekly budget', () => {
    const d = data({ budget: 150, target: '2026-12-23' })
    expect(weekSteps(d, 'b1', '2026-12-21', '2026-12-27').map((s) => s.id)).toEqual(['a', 'c'])
  })
  // AC-76
  it('flags budgets that add up past the week\'s free hours', () => {
    const d = data({ budget: 2400 }, { settings: settings({ dayHours: 6, weekendHours: 0 }) })
    expect(budgetsOverRoom(d)).toEqual({ budgets: 2400, room: 1800 })
    expect(budgetsOverRoom(data({ budget: 60 }))).toBeUndefined()
  })
})

describe('goal time and work hours', () => {
  // AC-31, AC-32
  it('reads the goal time for a day and knows work hours', () => {
    const s = settings({ goalTimes: { mon: '18:30', weekend: '10:00', fri: '' }, workHours: { start: '09:00', end: '17:30' } })
    expect(goalTimeOn(s, 'mon')).toBe('18:30')
    expect(goalTimeOn(s, 'fri')).toBeUndefined()
    expect(goalTimeOn(s, 'tue')).toBe('18:30')
    expect(goalTimeOn(s, 'weekend')).toBe('10:00')
    expect(inWorkHours(s, 'mon', '10:15')).toBe(true)
    expect(inWorkHours(s, 'mon', '18:30')).toBe(false)
    expect(inWorkHours(s, 'weekend', '10:15')).toBe(false)
  })
})

describe('review fixes', () => {
  it('never proposes an empty week because the first step is over budget', () => {
    const d = data({ budget: 60, target: '2026-12-23' })
    expect(weekSteps(d, 'b1', '2026-12-21', '2026-12-27').map((s) => s.id)).toEqual(['a'])
  })
  it('ignores half-set work hours', () => {
    expect(inWorkHours(settings({ workHours: { start: '', end: '17:30' } }), 'mon', '08:00')).toBe(false)
  })
  it('lets the weekend hold nothing', () => {
    expect(dayCapacity(settings({ weekendHours: 0 }), 'weekend')).toBe(0)
  })
})
