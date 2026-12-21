import { describe, expect, it, vi } from 'vitest'
import type { AppData, Block, DayKey, Week } from './types'

vi.mock('./text', () => {
  const plainText = (html: string) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
  return { plainText, textLength: (h: string) => plainText(h).length, isBlankHtml: (h: string) => plainText(h) === '', looksLikeUrl: () => false, normalizeUrl: (s: string) => s }
})

import { activeGoal, finishedPhases, goalBoard, parentOf, phaseSteps, weekSteps } from './board'
import { mergeDocs } from './merge'
import { spreadDates } from './components/RoadmapView'

const todo = (id: string, text: string, extra: Partial<Block> = {}): Block => ({ id, type: 'todo', text, done: false, ...extra })
const days = (over: Partial<Record<DayKey, Block[]>> = {}): Week['days'] => ({ mon: [], tue: [], wed: [], thu: [], fri: [], weekend: [], notes: [], ...over })

function data(): AppData {
  const goal: Block = {
    id: 'b1',
    type: 'goal',
    text: 'Pass B1',
    target: '2027-03-01',
    src: 'covers/b1.jpg',
    children: [
      { id: 'r1', type: 'reward', text: 'Move abroad', detail: 'Meets the residence rule' },
      { id: 'r2', type: 'reward', text: 'Talk with locals' },
      { id: 'p1', type: 'phase', text: 'Foundations' },
      { id: 'p2', type: 'phase', text: 'Listening' },
      { id: 'p3', type: 'phase', text: 'Mock exams' },
      todo('s3', 'Podcast ep 2', { goalId: 'b1', phaseId: 'p2' }),
    ],
  }
  return {
    version: 1,
    updatedAt: 1000,
    week: {
      id: 'w2',
      start: '2026-12-21',
      days: days({ mon: [todo('s2', 'Podcast ep 1', { done: true, goalId: 'b1', phaseId: 'p2' })] }),
    },
    archive: [{ id: 'w1', start: '2026-12-14', days: days({ tue: [todo('s1', 'Verb drills', { done: true, goalId: 'b1', phaseId: 'p1' })] }) }],
    lists: [{ id: 'g', name: 'Goals', kind: 'doc', goals: true, items: [goal] }],
    folders: [],
    routines: [],
    settings: { accent: 'iris', theme: 'system' },
  }
}

describe('goalBoard', () => {
  // AC-1, AC-23: target, cover, rewards and phases come from the goal and its child blocks.
  it('reads target, cover, rewards and phases from the goal block', () => {
    const b = goalBoard(data(), 'b1', '2026-12-21')!
    expect(b.name).toBe('Pass B1')
    expect(b.target).toBe('2027-03-01')
    expect(b.cover).toBe('covers/b1.jpg')
    expect(b.daysLeft).toBe(70)
    expect(b.rewards.map((r) => [r.title, r.detail])).toEqual([
      ['Move abroad', 'Meets the residence rule'],
      ['Talk with locals', undefined],
    ])
    expect(b.phases.map((p) => p.name)).toEqual(['Foundations', 'Listening', 'Mock exams'])
  })

  // AC-3, AC-24, AC-26: progress is computed from steps linked by phaseId, across week, archive and goals page.
  it('computes phase progress from linked steps and finds the current phase', () => {
    const b = goalBoard(data(), 'b1', '2026-12-21')!
    expect(b.phases.map((p) => [p.done, p.total, p.complete])).toEqual([
      [1, 1, true],
      [1, 2, false],
      [0, 0, false],
    ])
    expect(b.current).toBe('p2')
  })

  // AC-37: a small goal with no phases, target or cover still reads.
  it('reads a bare goal with only a reward', () => {
    const d = data()
    d.lists[0].items = [{ id: 'g2', type: 'goal', text: 'Read 2 books', children: [{ id: 'r', type: 'reward', text: 'Calm evenings' }] }]
    const b = goalBoard(d, 'g2', '2026-12-21')!
    expect(b.target).toBeUndefined()
    expect(b.daysLeft).toBeUndefined()
    expect(b.phases).toEqual([])
    expect(b.current).toBeUndefined()
    expect(b.rewards).toHaveLength(1)
  })

  it('returns undefined for an unknown goal', () => {
    expect(goalBoard(data(), 'nope', '2026-12-21')).toBeUndefined()
  })
})

// AC-22, AC-25, AC-28: concurrent board edits on two devices merge without loss.
describe('board merges', () => {
  const goalOf = (d: AppData) => d.lists[0].items[0]
  const kids = (d: AppData) => goalOf(d).children!

  it('keeps a reward added on one device and a phase renamed on the other', () => {
    const base = data()
    const local = structuredClone(base)
    local.updatedAt = 2000
    kids(local).push({ id: 'r3', type: 'reward', text: 'Raise at work' })
    const remote = structuredClone(base)
    remote.updatedAt = 3000
    kids(remote).find((b) => b.id === 'p2')!.text = 'Listening daily'
    const out = mergeDocs(base, local, remote)
    expect(kids(out).find((b) => b.id === 'r3')?.text).toBe('Raise at work')
    expect(kids(out).find((b) => b.id === 'p2')?.text).toBe('Listening daily')
  })

  it('keeps a step moved to another phase alongside a rename on the other device', () => {
    const base = data()
    const local = structuredClone(base)
    local.updatedAt = 2000
    local.week.days.mon[0].phaseId = 'p3'
    const remote = structuredClone(base)
    remote.updatedAt = 3000
    remote.week.days.mon[0].text = 'Podcast episode 1'
    const out = mergeDocs(base, local, remote)
    expect(out.week.days.mon[0].phaseId).toBe('p3')
    expect(out.week.days.mon[0].text).toBe('Podcast episode 1')
  })

  it('lets an edit beat a delete on a reward', () => {
    const base = data()
    const local = structuredClone(base)
    local.updatedAt = 2000
    goalOf(local).children = kids(local).filter((b) => b.id !== 'r2')
    const remote = structuredClone(base)
    remote.updatedAt = 3000
    kids(remote).find((b) => b.id === 'r2')!.text = 'Talk with neighbours'
    const out = mergeDocs(base, local, remote)
    expect(kids(out).find((b) => b.id === 'r2')?.text).toBe('Talk with neighbours')
  })

  it('takes the newer target date when both devices change it', () => {
    const base = data()
    const local = structuredClone(base)
    local.updatedAt = 2000
    goalOf(local).target = '2027-04-01'
    const remote = structuredClone(base)
    remote.updatedAt = 3000
    goalOf(remote).target = '2027-05-01'
    expect(goalOf(mergeDocs(base, local, remote)).target).toBe('2027-05-01')
  })

  // AC-29: older saved data with none of the new fields still reads.
  it('reads a goal saved before the board existed', () => {
    const d = data()
    d.lists[0].items = [{ id: 'old', type: 'goal', text: 'Hiring' }]
    const b = goalBoard(d, 'old', '2026-12-21')!
    expect(b.rewards).toEqual([])
    expect(b.phases).toEqual([])
  })
})

// AC-8, AC-9, AC-10: open steps spread toward the target via workback; this week's share is proposed, not placed.
describe('weekSteps', () => {
  function plan(): AppData {
    const d = data()
    const g = d.lists[0].items[0]
    g.children!.push(
      todo('s4', 'Mock paper 1', { goalId: 'b1', phaseId: 'p3' }),
      todo('s5', 'Mock paper 2', { goalId: 'b1', phaseId: 'p3' }),
    )
    return d
  }

  it('proposes the first open steps, in phase order, that fall in this week', () => {
    const out = weekSteps(plan(), 'b1', '2026-12-21', '2026-12-27')
    expect(out.map((s) => s.id)).toEqual(['s3'])
  })

  it('proposes everything left when the target is close', () => {
    const d = plan()
    d.lists[0].items[0].target = '2026-12-24'
    expect(weekSteps(d, 'b1', '2026-12-21', '2026-12-27').map((s) => s.id)).toEqual(['s3', 's4', 's5'])
  })

  it('leaves out steps already on the week and finished ones', () => {
    const d = plan()
    d.lists[0].items[0].target = '2026-12-24'
    d.week.days.tue = [todo('s4', 'Mock paper 1', { goalId: 'b1', phaseId: 'p3' })]
    d.lists[0].items[0].children = d.lists[0].items[0].children!.filter((b) => b.id !== 's4')
    expect(weekSteps(d, 'b1', '2026-12-21', '2026-12-27').map((s) => s.id)).toEqual(['s3', 's5'])
  })

  it('offers the next three steps when there is no target', () => {
    const d = plan()
    delete d.lists[0].items[0].target
    expect(weekSteps(d, 'b1', '2026-12-21', '2026-12-27').map((s) => s.id)).toEqual(['s3', 's4', 's5'])
  })
})

describe('phase rewards and vision', () => {
  it('puts a phase reward on its phase, keeps goal rewards apart, and reads the vision board', () => {
    const d = data()
    d.lists[0].items[0].children!.push(
      { id: 'r3', type: 'reward', text: 'New headphones', phaseId: 'p2' },
      { id: 'v1', type: 'image', text: '', src: 'https://x/y.jpg', vision: true },
      { id: 'v2', type: 'text', text: 'Fluent by spring', vision: true },
    )
    const b = goalBoard(d, 'b1', '2026-12-21')!
    expect(b.rewards.map((r) => r.id)).toEqual(['r1', 'r2'])
    expect(b.phases.find((p) => p.id === 'p2')!.reward?.title).toBe('New headphones')
    expect(b.vision).toEqual([{ id: 'v1', src: 'https://x/y.jpg' }, { id: 'v2', quote: 'Fluent by spring' }])
    expect(b.progress).toBeCloseTo((1 + 1 / 2 + 0) / 3)
  })
})

describe('phase groups', () => {
  it('nests phases one level, sums a group from its sub-phases, and keeps now on a leaf', () => {
    const d = data()
    const kids = d.lists[0].items[0].children!
    kids.push({ id: 'g1', type: 'phase', text: 'Later on' })
    for (const k of kids) if (k.id === 'p2' || k.id === 'p3') k.phaseParent = 'g1'
    // A phase inside a sub-phase is too deep: it falls back to the top level.
    kids.push({ id: 'deep', type: 'phase', text: 'Too deep', phaseParent: 'p2' })
    const b = goalBoard(d, 'b1', '2026-12-21')!
    expect(b.phases.map((p) => [p.id, p.parent ?? null])).toEqual([['p1', null], ['g1', null], ['p2', 'g1'], ['p3', 'g1'], ['deep', null]])
    const g = b.phases.find((p) => p.id === 'g1')!
    expect(g.subs).toEqual(['p2', 'p3'])
    expect([g.done, g.total, g.complete]).toEqual([1, 2, false])
    expect(b.current).toBe('p2')
    expect(b.progress).toBeCloseTo((1 + 1 / 2 + 0 + 0) / 4)
  })
})

describe('stage dates', () => {
  it('marks an unfinished stage past its end as behind, and a group spans its stages', () => {
    const d = data()
    const kids = d.lists[0].items[0].children!
    kids.push({ id: 'g1', type: 'phase', text: 'Later on' })
    for (const k of kids) {
      if (k.id === 'p2') Object.assign(k, { phaseParent: 'g1', phaseStart: '2026-11-01', phaseEnd: '2026-12-01' })
      if (k.id === 'p3') Object.assign(k, { phaseParent: 'g1', phaseStart: '2026-12-02', phaseEnd: '2027-02-01' })
    }
    const b = goalBoard(d, 'b1', '2026-12-21')!
    const p = (id: string) => b.phases.find((x) => x.id === id)!
    expect(p('p2').behind).toBe(true)
    expect(p('p3').behind).toBe(false)
    expect([p('g1').start, p('g1').end]).toEqual(['2026-11-01', '2027-02-01'])
  })
  it('spreads undated stages evenly from after the last dated one up to the target', () => {
    const d = data()
    const kids = d.lists[0].items[0].children!
    for (const k of kids) if (k.id === 'p1') Object.assign(k, { phaseStart: '2026-12-01', phaseEnd: '2026-12-31' })
    const b = goalBoard(d, 'b1', '2026-12-21')!
    const out = spreadDates(b.phases, '2026-12-21', '2027-03-01')
    expect(out.map((x) => x.id)).toEqual(['p2', 'p3'])
    expect(out[0].start).toBe('2027-01-01')
    expect(out[1].end).toBe('2027-02-28')
    expect(out[0].end < out[1].start).toBe(true)
  })
})

describe('current phase and linked steps', () => {
  it('stays on an empty earlier phase when steps go to a later one', () => {
    const d = data()
    d.lists[0].items[0].children!.unshift({ id: 'p0', type: 'phase', text: 'Warm-up' })
    expect(goalBoard(d, 'b1', '2026-12-21')!.current).toBe('p0')
  })
  it('proposes steps linked to the goal from another page', () => {
    const d = data()
    d.lists.push({ id: 'other', name: 'Notes', kind: 'doc', items: [todo('x', 'Book tutor', { goalId: 'b1' })] })
    d.lists[0].items[0].target = '2026-12-24'
    expect(weekSteps(d, 'b1', '2026-12-21', '2026-12-27').map((s) => s.id)).toContain('x')
  })
  it('proposes everything left when the target has passed', () => {
    const d = data()
    d.lists[0].items[0].target = '2026-12-01'
    expect(weekSteps(d, 'b1', '2026-12-21', '2026-12-27').map((s) => s.id)).toEqual(['s3'])
  })
})

describe('activeGoal and parentOf', () => {
  // AC-4: the strip shows the nearest upcoming target.
  it('picks the nearest upcoming target, then a goal with a reward', () => {
    const d = data()
    d.lists[0].items.push({ id: 'g2', type: 'goal', text: 'Run 10k', target: '2027-01-10' }, { id: 'g3', type: 'goal', text: 'Old', target: '2026-01-01' })
    expect(activeGoal(d, '2026-12-21')?.id).toBe('g2')
    d.lists[0].items = [{ id: 'g4', type: 'goal', text: 'Read', children: [{ id: 'r', type: 'reward', text: 'Calm' }] }]
    expect(activeGoal(d, '2026-12-21')?.id).toBe('g4')
    d.lists[0].items = [{ id: 'g5', type: 'goal', text: 'Bare' }]
    expect(activeGoal(d, '2026-12-21')).toBeUndefined()
  })
  it('finds the block holding a nested goal', () => {
    const items: Block[] = [{ id: 't', type: 'toggle', text: '', children: [{ id: 'g', type: 'goal', text: 'x' }] }]
    expect(parentOf(items, 'g')).toBe('t')
    expect(parentOf(items, 't')).toBeUndefined()
  })
})

describe('finishedPhases', () => {
  it('names a phase when its last open step is ticked', () => {
    const before = data()
    const after = structuredClone(before)
    after.lists[0].items[0].children!.find((b) => b.id === 's3')!.done = true
    expect(finishedPhases(before, after)).toEqual([{ id: 'p2', total: 2 }])
  })
  it('stays quiet when a phase completes because an open step was removed', () => {
    const before = data()
    const after = structuredClone(before)
    after.lists[0].items[0].children = after.lists[0].items[0].children!.filter((b) => b.id !== 's3')
    expect(finishedPhases(before, after)).toEqual([])
  })
})

describe('phaseSteps', () => {
  it('finds a phase\'s steps on days and pages, with where they live, done ones last', () => {
    const d = {
      version: 1,
      week: { id: 'w', start: '2026-12-21', days: { mon: [{ id: 'a', type: 'todo', text: 'A', done: true, phaseId: 'p' }], tue: [], wed: [], thu: [], fri: [], weekend: [], notes: [] } },
      archive: [],
      lists: [{ id: 'g', name: 'Goals', kind: 'doc', goals: true, items: [{ id: 'G', type: 'goal', text: 'G', children: [{ id: 'b', type: 'todo', text: 'B', done: false, phaseId: 'p' }] }] }],
      folders: [],
      routines: [],
      settings: { accent: 'iris', theme: 'system' },
    } as unknown as AppData
    expect(phaseSteps(d, 'p').map((s) => [s.block.id, s.where, s.parentId])).toEqual([
      ['b', 'Goals', 'G'],
      ['a', 'mon', undefined],
    ])
  })
})

describe('pastPhaseSteps', () => {
  it('lists done steps from archived weeks, newest first', async () => {
    const { pastPhaseSteps } = await import('./board')
    const w = (start: string, text: string) => ({ id: start, start, days: { mon: [{ id: text, type: 'todo', text, done: true, phaseId: 'p' }], tue: [], wed: [], thu: [], fri: [], weekend: [], notes: [] } })
    const data = { archive: [w('2026-12-07', 'old'), w('2026-12-14', 'new')] } as never
    expect(pastPhaseSteps(data, 'p').map((s) => s.text)).toEqual(['new', 'old'])
  })
})
