import { describe, expect, it, vi } from 'vitest'
import type { AppData, Block, DayKey, Week } from './types'

vi.mock('./text', () => {
  const plainText = (html: string) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
  return { plainText, textLength: (h: string) => plainText(h).length, isBlankHtml: (h: string) => plainText(h) === '', looksLikeUrl: () => false, normalizeUrl: (s: string) => s }
})

import { clashTitle, moveRank, pushedStages, rankedGoals, roadmap } from './roadmap'

const days = (over: Partial<Record<DayKey, Block[]>> = {}): Week['days'] => ({ mon: [], tue: [], wed: [], thu: [], fri: [], weekend: [], notes: [], ...over })
const steps = (goal: string, phase: string, n: number, minutes: number): Block[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${phase}-s${i}`, type: 'todo', text: 'step', done: false, goalId: goal, phaseId: phase, minutes }))

// Monday Jan 25 2027 is this week; the roadmap opens at Jan 4.
function data(extra: Partial<AppData['settings']> = {}): AppData {
  const run: Block = {
    id: 'run',
    type: 'goal',
    text: 'Run a half marathon',
    target: '2027-03-20',
    children: [
      { id: 'base', type: 'phase', text: 'Base', phaseStart: '2027-01-04', phaseEnd: '2027-01-31' },
      { id: 'build', type: 'phase', text: 'Build', phaseStart: '2027-02-01', phaseEnd: '2027-02-21' },
    ],
  }
  const site: Block = {
    id: 'site',
    type: 'goal',
    text: 'Ship portfolio site',
    children: [{ id: 'sbuild', type: 'phase', text: 'Build', phaseStart: '2027-02-01', phaseEnd: '2027-02-21' }],
  }
  const saved: Block = { id: 'save', type: 'goal', text: 'Save', paused: true, children: [{ id: 'm', type: 'phase', text: 'Monthly', phaseStart: '2027-02-01', phaseEnd: '2027-02-21' }] }
  return {
    version: 1,
    updatedAt: 1,
    week: { id: 'w', start: '2027-01-25', days: days() },
    archive: [{ id: 'a', start: '2027-01-18', days: days({ mon: [{ id: 'd1', type: 'todo', text: 'x', done: true, goalId: 'run', phaseId: 'base', minutes: 90 }] }) }],
    lists: [
      {
        id: 'g',
        name: 'Goals',
        kind: 'doc',
        goals: true,
        // 3 weeks × 6h = 18h on each Build, 6h a week each: 12h a week together.
        items: [run, site, saved, ...steps('run', 'build', 9, 120), ...steps('site', 'sbuild', 9, 120), ...steps('save', 'm', 9, 120)],
      },
    ],
    folders: [],
    routines: [],
    settings: { accent: 'iris', theme: 'system', ...extra },
  }
}

describe('roadmap', () => {
  it('lays twelve weeks from three weeks back, with today in the fourth', () => {
    const r = roadmap(data(), '2027-01-25')
    expect(r.weeks).toHaveLength(12)
    expect(r.weeks[0]).toMatchObject({ start: '2027-01-04', label: 'Jan 4' })
    expect(r.weeks[4].label).toBe('Feb 1')
    expect(r.weeks[3].current).toBe(true)
    expect(r.today).toBeCloseTo(21.5 / 84)
  })

  it('places each dated stage by its dates and fills it by steps done', () => {
    const row = roadmap(data(), '2027-01-25').rows[0]
    expect(row.goal.id).toBe('run')
    expect(row.stages.map((s) => s.name)).toEqual(['Base', 'Build'])
    expect(row.stages[1].left).toBeCloseTo(28 / 84)
    expect(row.stages[1].width).toBeCloseTo(21 / 84)
    expect(row.target).toBeCloseTo(75 / 84)
  })

  it('spreads open steps over their stage weeks, counts done work in past weeks and skips paused goals', () => {
    const r = roadmap(data(), '2027-01-25')
    expect(r.load.map((w) => w.minutes)).toEqual([0, 0, 90, 0, 720, 720, 720, 0, 0, 0, 0, 0])
    expect(r.load[4].over).toBe(true)
    expect(r.rows[2]).toMatchObject({ paused: true, rank: undefined, meta: 'Paused' })
  })

  it('names the first overloaded stretch, who is in it, and fixes on the lowest-ranked goal', () => {
    const c = roadmap(data(), '2027-01-25').clash!
    expect(clashTitle(c)).toBe('Feb 1 – 21 asks for 12h a week. You have 7h.')
    expect(c.says).toBe('Run a half marathon “Build” and Ship portfolio site “Build” land on the same three weeks.')
    expect(c.push).toMatchObject({ phaseId: 'sbuild', weeks: 3 })
    expect(c.pause?.id).toBe('site')
    expect(c.hours).toBe(12)
  })

  it('has no clash when the weekly goal time covers it', () => {
    expect(roadmap(data({ goalWeekHours: 12 }), '2027-01-25').clash).toBeUndefined()
  })

  it('follows the stored rank', () => {
    const d = data({ goalRank: ['site'] })
    expect(rankedGoals(d).map((g) => g.id)).toEqual(['site', 'run', 'save'])
    expect(roadmap(d, '2027-01-25').clash?.push?.phaseId).toBe('build')
    expect(moveRank(d, 'save', 0)).toEqual(['save', 'site', 'run'])
  })
})

describe('pushedStages', () => {
  it('moves a stage and every later one by whole weeks', () => {
    const run = rankedGoals(data())[0]
    expect(pushedStages(run, 'build', 2)).toEqual([{ id: 'build', phaseStart: '2027-02-15', phaseEnd: '2027-03-07' }])
    expect(pushedStages(run, 'base', 1).map((p) => p.id)).toEqual(['base', 'build'])
  })
})

describe('windowLabel', () => {
  it('names the months shown, with the year once when it does not change', async () => {
    const { windowLabel } = await import('./roadmap')
    expect(windowLabel(roadmap(data(), '2027-01-25'))).toBe('Jan – Mar 2027')
  })
})
