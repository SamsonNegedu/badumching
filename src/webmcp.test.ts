import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { activeGoal } from './board'

// The tools reach for the browser in a few places; none of that is under test here.
vi.hoisted(() => {
  const mem = new Map<string, string>()
  Object.assign(globalThis, {
    localStorage: {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    },
  })
})
vi.mock('./text', () => {
  const plainText = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
  return { plainText, textLength: (h: string) => plainText(h).length, isBlankHtml: (h: string) => plainText(h) === '', looksLikeUrl: () => false, normalizeUrl: (s: string) => s }
})
vi.mock('./sync', () => ({ useSync: { getState: () => ({}), setState: () => {} } }))
vi.mock('./calendar', () => ({ importWeekMeetings: async () => {} }))
vi.mock('./components/Sidebar', () => ({ ACCENTS: [] }))

import { useStore } from './store'
import { TOOL_SPECS, clipOutput } from './webmcp'
import type { Block } from './types'

const call = async (name: string, args: Record<string, unknown> = {}) => String(await TOOL_SPECS.find((t) => t.name === name)!.execute(args))
const data = () => useStore.getState().data
const monday = () => data().week.days.mon.map((b) => b.text)
const page = (name: string) => data().lists.find((l) => l.name === name)!

beforeEach(async () => {
  const s = useStore.getState()
  // An empty planner, and an undo stack with nothing left over from the test before.
  s.replaceData({ ...data(), checkins: undefined, week: { ...data().week, checkins: undefined, days: { mon: [], tue: [], wed: [], thu: [], fri: [], weekend: [], notes: [] } }, lists: [], archive: [] })
  while ((await call('undo_last')).startsWith('"')) {
    /* drop actions the last test left behind */
  }
})

describe('undo_last', () => {
  it('takes back the right call once the undo stack is full', async () => {
    const s = useStore.getState()
    for (let i = 0; i < 60; i++) s.addBlock({ kind: 'day', day: 'mon' }, `by hand ${i}`, 'todo')
    expect(s.historyLength()).toBe(50)
    await call('add_items', { items: [{ text: 'from the tool', where: 'Monday' }] })
    expect(monday()).toContain('from the tool')
    expect(await call('undo_last')).toMatch(/^Put back: Added 1 item/)
    expect(monday()).not.toContain('from the tool')
    expect(monday()).toHaveLength(60)
  })

  it('stops for hand-made changes, and refuses a call whose steps are gone', async () => {
    const s = useStore.getState()
    await call('add_items', { items: [{ text: 'tool one', where: 'Monday' }] })
    s.addBlock({ kind: 'day', day: 'mon' }, 'by hand', 'todo')
    await expect(call('undo_last')).rejects.toThrow(/1 change made by hand since/)
    // A document from elsewhere clears the stack; the stack growing back must not look like the old call.
    s.replaceData({ ...data() })
    s.addBlock({ kind: 'day', day: 'mon' }, 'later 1', 'todo')
    s.addBlock({ kind: 'day', day: 'mon' }, 'later 2', 'todo')
    expect(await call('undo_last')).toMatch(/can no longer be put back/)
    expect(monday()).toEqual(['tool one', 'by hand', 'later 1', 'later 2'])
  })

  it('can take back what a failed call left behind', async () => {
    const s = useStore.getState()
    s.addList('Goals', 'doc', { items: [{ id: 'g1', type: 'goal', text: 'Ship' } as Block] })
    // The second item is bad, so the first must not land either.
    await expect(call('plan_goal', { goal: 'Ship', confirmed: true, items: [{ text: 'a', where: 'Monday' }, { text: 'b', where: 'Monday', estimate: 'soon' }] })).rejects.toThrow(/Item 2 \("b"\).*Nothing was added/)
    expect(monday()).toEqual([])
    expect(await call('undo_last')).toMatch(/^Nothing to put back/)
  })
})

describe('lookups leave the document alone', () => {
  it('get_items on a journal with no entry for today does not start one', async () => {
    const s = useStore.getState()
    s.addList('Gratitude Journal', 'journal', { entries: [] })
    const before = data()
    const depth = s.historyLength()
    await call('get_items', { where: 'Gratitude Journal' })
    await call('get_items', { where: 'Gratitude Journal', date: '2026-01-05' })
    await expect(call('complete_item', { item: 'nothing', where: 'Gratitude Journal' })).rejects.toThrow()
    expect(data()).toBe(before)
    expect(s.historyLength()).toBe(depth)
  })

  it('add_items starts the entry it writes into, and starts none when an item is bad', async () => {
    const s = useStore.getState()
    s.addList('Gratitude Journal', 'journal', { entries: [] })
    await expect(call('add_items', { items: [{ text: 'fine', where: 'Gratitude Journal' }, { text: 'bad', where: 'Monday', estimate: 'soon' }] })).rejects.toThrow(/Nothing was added/)
    expect(page('Gratitude Journal').entries).toEqual([])
    await call('add_items', { items: [{ text: 'the sun', where: 'Gratitude Journal', date: '2026-01-05' }] })
    const entries = page('Gratitude Journal').entries!
    expect(entries).toHaveLength(1)
    expect(entries[0].date).toBe('2026-01-05')
    expect(entries[0].blocks.map((b) => b.text)).toContain('the sun')
  })

  it('rejects a day that does not exist', async () => {
    useStore.getState().addList('Roadmap', 'doc', { items: [] })
    await expect(call('get_items', { where: 'Roadmap', date: '2026-02-31' })).rejects.toThrow(/YYYY-MM-DD/)
  })
})

describe('add_items', () => {
  it('takes one item or several, and is the only tool that adds items', async () => {
    expect(TOOL_SPECS.some((t) => t.name === 'add_item')).toBe(false)
    expect(await call('add_items', { items: [{ text: 'just one', where: 'Monday' }] })).toMatch(/^Added 1 item\./)
    expect(await call('add_items', { items: [{ text: 'two', where: 'Monday' }, { text: 'three', where: 'Tuesday' }] })).toMatch(/^Added 2 items\./)
    // An item's fields with no list around them still land as one item.
    await call('add_items', { text: 'bare', where: 'Monday' })
    expect(monday()).toEqual(['just one', 'two', 'bare'])
    await expect(call('add_items', {})).rejects.toThrow(/Give at least one item/)
  })

  it('drops a calendar or a goal onto a page', async () => {
    useStore.getState().addList('Trip', 'doc', { items: [] })
    await call('add_items', { items: [{ type: 'calendar', where: 'Trip' }, { text: 'See the coast', type: 'goal', where: 'Trip' }] })
    expect(page('Trip').items.map((b) => b.type)).toEqual(['calendar', 'goal'])
  })

  it('names no tool that does not exist, in any description or in llms.txt', async () => {
    const { readFileSync } = await import('node:fs')
    const names = new Set(TOOL_SPECS.map((t) => t.name))
    const words = (text: string) => text.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? []
    // Words with an underscore that are parameters or field names, not tools.
    const notTools = new Set(['goals_page', 'meeting_times', 'goal_labels'])
    const sources = [readFileSync('public/llms.txt', 'utf8'), readFileSync('src/webmcp.ts', 'utf8').replace(/^import[^\n]*$/gm, '')]
    const verbs = /^(get|add|set|edit|move|delete|complete|open|create|plan|undo|redo|close|start|finish|confirm|mine|prep|remove|goal|search|kickoff)_/
    const missing = [...new Set(sources.flatMap(words))].filter((w) => verbs.test(w) && !names.has(w) && !notTools.has(w))
    expect(missing).toEqual([])
  })
})

describe('edit_item', () => {
  it('changes nothing when one field is bad', async () => {
    await call('add_items', { items: [{ text: 'Standup', where: 'Monday' }] })
    await expect(call('edit_item', { item: 'Standup', text: 'Renamed', estimate: '1h', type: 'banana' })).rejects.toThrow(/Nothing was changed/)
    const b = data().week.days.mon[0]
    expect(b.text).toBe('Standup')
    expect(b.minutes).toBeUndefined()
  })

  it('only turns an item into the kinds it documents', async () => {
    await call('add_items', { items: [{ text: 'Standup', where: 'Monday' }] })
    for (const type of ['calendar', 'goal', 'divider']) {
      await expect(call('edit_item', { item: 'Standup', type })).rejects.toThrow(/type must be one of/)
    }
    expect(data().week.days.mon[0].type).toBe('todo')
    await call('edit_item', { item: 'Standup', type: 'bullet' })
    expect(data().week.days.mon[0].type).toBe('bullet')
  })
})

describe('move_item', () => {
  it('places an item above another on a day of a page calendar', async () => {
    useStore.getState().addList('Roadmap', 'doc', { items: [] })
    await call('add_items', { items: [{ text: 'Ship beta', where: 'Roadmap', date: '2026-11-20' }] })
    await call('add_items', { items: [{ text: 'Write notes', where: 'Monday' }] })
    await call('move_item', { item: 'Write notes', to: 'Roadmap', date: '2026-11-20', before: 'Ship beta' })
    expect(page('Roadmap').schedule!['2026-11-20'].map((b) => b.text)).toEqual(['Write notes', 'Ship beta'])
  })

  it('adds no calendar when the anchor is not there', async () => {
    useStore.getState().addList('Roadmap', 'doc', { items: [] })
    await call('add_items', { items: [{ text: 'Write notes', where: 'Monday' }] })
    await expect(call('move_item', { item: 'Write notes', to: 'Roadmap', date: '2026-11-20', before: 'Ship beta' })).rejects.toThrow(/Nothing was moved/)
    expect(page('Roadmap').items).toEqual([])
    expect(monday()).toEqual(['Write notes'])
  })
})

describe('finding an item', () => {
  it('reads a short query as text, not as the start of an id', async () => {
    const s = useStore.getState()
    s.insertBlocks({ kind: 'day', day: 'mon' }, undefined, [
      { id: 'ad0000aa', type: 'todo', text: 'Water the plants', done: false },
      { id: 'ffff0000', type: 'todo', text: 'Ad copy', done: false },
    ], undefined, false)
    expect(await call('complete_item', { item: 'ad' })).toMatch(/Checked off "Ad copy"/)
    expect(await call('complete_item', { item: 'ad0000' })).toMatch(/Checked off "Water the plants"/)
  })
})

describe('long answers', () => {
  it('cuts at a line and says what is missing', () => {
    const long = Array.from({ length: 80 }, (_, i) => `- line number ${i} with some words on it`).join('\n')
    const out = clipOutput(long)
    expect(out.length).toBeLessThanOrEqual(1400)
    const kept = out.split('\n').filter((l) => l.startsWith('- line')).length
    expect(out).toContain(`… cut here: ${80 - kept} more lines not shown.`)
    expect(clipOutput('short')).toBe('short')
  })

  it('accounts for every day of a week too full to list whole', async () => {
    const s = useStore.getState()
    for (const day of ['mon', 'tue', 'wed', 'thu', 'fri'] as const) {
      for (let i = 0; i < 9; i++) s.addBlock({ kind: 'day', day }, `${day} thing number ${i} to get done`, 'todo')
    }
    const out = clipOutput(await call('get_items'))
    expect(out.length).toBeLessThanOrEqual(1400)
    expect(out).not.toContain('cut here')
    for (const label of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Weekend', 'Notes']) expect(out).toContain(label)
    expect(out).toMatch(/9 items, 9 open; get_items with where: "/)
  })
})

describe('annotations', () => {
  it('flags the tools that hand back imported meeting titles', () => {
    for (const name of ['get_items', 'search', 'prep_meetings', 'get_review', 'get_stale']) {
      expect(TOOL_SPECS.find((t) => t.name === name)!.annotations?.untrustedContentHint, name).toBe(true)
    }
  })

  it('keeps descriptions within the size agents are given', () => {
    for (const t of TOOL_SPECS) expect(t.description.length, t.name).toBeLessThanOrEqual(500)
  })
})

describe('reward board tools', () => {
  const goalsPage = () => page('Goals').items[0]
  const kids = () => goalsPage().children ?? []
  beforeEach(() => {
    useStore.getState().addList('Goals', 'doc', { goals: true, items: [{ id: 'g1', type: 'goal', text: 'Pass B1' } as Block] })
  })

  // AC-14, AC-15, AC-16, AC-13
  it('sets target, adds rewards and phases, and reads them back on the board', async () => {
    await call('set_goal_target', { goal: 'Pass B1', target: '2027-03-01' })
    await call('add_reward', { goal: 'Pass B1', title: 'Move abroad', detail: 'Residence rule' })
    await call('add_phase', { goal: 'Pass B1', name: 'Foundations' })
    await call('add_phase', { goal: 'Pass B1', name: 'Listening' })
    expect(goalsPage().target).toBe('2027-03-01')
    expect(kids().map((b) => [b.type, b.text])).toEqual([
      ['reward', 'Move abroad'],
      ['phase', 'Foundations'],
      ['phase', 'Listening'],
    ])
    const out = await call('get_goal_board', { goal: 'Pass B1' })
    expect(out).toMatch(/Target 2027-03-01/)
    expect(out).toMatch(/★ Move abroad — Residence rule/)
    expect(out).toMatch(/→ Foundations: 0 of 0 done/)
  })

  it('edits and removes rewards, renames, moves and removes phases', async () => {
    await call('add_reward', { goal: 'Pass B1', title: 'Move abroad' })
    await call('edit_reward', { goal: 'Pass B1', reward: 'move', title: 'Move to Berlin', detail: 'Visa' })
    expect(kids()[0]).toMatchObject({ text: 'Move to Berlin', detail: 'Visa' })
    await call('add_phase', { goal: 'Pass B1', name: 'A' })
    await call('add_phase', { goal: 'Pass B1', name: 'B' })
    await call('move_phase', { goal: 'Pass B1', phase: 'B', direction: 'earlier' })
    expect(kids().filter((b) => b.type === 'phase').map((b) => b.text)).toEqual(['B', 'A'])
    await call('edit_phase', { goal: 'Pass B1', phase: 'A', name: 'Listening' })
    await call('remove_phase', { goal: 'Pass B1', phase: 'B' })
    await call('remove_reward', { goal: 'Pass B1', reward: 'Berlin' })
    expect(kids().map((b) => b.text)).toEqual(['Listening'])
    await expect(call('edit_phase', { goal: 'Pass B1', phase: 'nope', name: 'x' })).rejects.toThrow(/No phase matching "nope".*Listening/)
  })

  it('records the why, and reads it back first on the board', async () => {
    await call('set_goal_target', { goal: 'Pass B1', why: 'So I can work in Berlin' })
    expect(goalsPage().detail).toBe('So I can work in Berlin')
    expect(await call('get_goal_board', { goal: 'Pass B1' })).toMatch(/Why: "So I can work in Berlin"/)
    await call('set_goal_target', { goal: 'Pass B1', why: 'none' })
    expect(goalsPage().detail).toBeUndefined()
  })

  it('dates phases, regroups them, and refuses what does not fit', async () => {
    await call('add_phase', { goal: 'Pass B1', name: 'Term 1' })
    await call('add_phase', { goal: 'Pass B1', name: 'Grammar' })
    await call('add_phase', { goal: 'Pass B1', name: 'Exam' })
    await call('edit_phase', { goal: 'Pass B1', phase: 'Exam', start: '2027-01-10', end: '2027-01-15' })
    await call('edit_phase', { goal: 'Pass B1', phase: 'Grammar', parent: 'Term 1' })
    const phases = () => kids().filter((b) => b.type === 'phase')
    expect(phases().find((b) => b.text === 'Exam')).toMatchObject({ phaseStart: '2027-01-10', phaseEnd: '2027-01-15' })
    expect(phases().find((b) => b.text === 'Grammar')?.phaseParent).toBe(phases().find((b) => b.text === 'Term 1')?.id)
    const out = await call('get_goal_board', { goal: 'Pass B1' })
    expect(out).toMatch(/Term 1: .*a group of 1/)
    expect(out).toMatch(/Exam: .*2027-01-10 to 2027-01-15/)
    await expect(call('edit_phase', { goal: 'Pass B1', phase: 'Exam', end: '2027-01-01' })).rejects.toThrow(/before the start/)
    await expect(call('edit_phase', { goal: 'Pass B1', phase: 'Exam', parent: 'Grammar' })).rejects.toThrow(/one level deep/)
    await expect(call('edit_phase', { goal: 'Pass B1', phase: 'Term 1', parent: 'Exam' })).rejects.toThrow(/is a group itself/)
    await call('edit_phase', { goal: 'Pass B1', phase: 'Grammar', parent: 'none' })
    expect(phases().find((b) => b.text === 'Grammar')?.phaseParent).toBeUndefined()
  })

  it('adds steps straight into a phase, and finds them by id or goal wherever they are', async () => {
    await call('add_phase', { goal: 'Pass B1', name: 'Term 1' })
    await call('add_phase', { goal: 'Pass B1', name: 'Grammar', parent: 'Term 1' })
    await expect(call('add_items', { items: [{ text: 'x', where: 'Goals', goal: 'Pass B1', phase: 'Term 1' }] })).rejects.toThrow(/is a group/)
    await expect(call('add_items', { items: [{ text: 'x', where: 'Goals', phase: 'Grammar' }] })).rejects.toThrow(/needs its goal/)
    const out = await call('add_items', { items: [{ text: 'Verb tables', where: 'Goals', goal: 'Pass B1', phase: 'Grammar', estimate: '2h' }] })
    const step = kids().find((b) => b.text === 'Verb tables')!
    expect(step).toMatchObject({ phaseId: kids().find((b) => b.text === 'Grammar')!.id, minutes: 120 })
    // An id is found on its page with no where; the same text elsewhere does not get in the way.
    useStore.getState().addList('Other', 'doc', { items: [{ id: 'o1', type: 'todo', text: 'Verb tables' } as Block] })
    expect(out).toMatch(new RegExp(step.id.slice(0, 6)))
    await call('complete_item', { item: step.id.slice(0, 6) })
    expect(kids().find((b) => b.id === step.id)?.done).toBe(true)
    await call('complete_item', { item: 'Verb tables', goal: 'Pass B1', done: false })
    await expect(call('edit_item', { item: step.id.slice(0, 6), due: '2027-02-30' })).rejects.toThrow(/not a date/)
    await call('edit_item', { item: step.id.slice(0, 6), due: '2027-01-12' })
    expect(kids().find((b) => b.id === step.id)?.due).toBe('2027-01-12')
    await expect(call('edit_phase', { goal: 'Pass B1', phase: 'Grammar', end: '2027-01-12T09:30' })).rejects.toThrow(/edit_item/)
    await call('edit_item', { item: step.id.slice(0, 6), due: '2027-01-12 9:30' })
    expect(kids().find((b) => b.id === step.id)?.due).toBe('2027-01-12T09:30')
    expect(kids().find((b) => b.id === step.id)?.done).toBeFalsy()
  })

  it('creates a goal itself, making a Goals page when there is none', async () => {
    useStore.setState((st) => ({ data: { ...st.data, lists: st.data.lists.filter((l) => !l.items?.some((b) => b.type === 'goal')) } }))
    await expect(call('set_goal_target', { goal: 'Surprise', why: 'x' })).rejects.toThrow(/create_goal/)
    const out = await call('create_goal', { name: 'Plan the surprise', why: 'Make it unforgettable', target: '2027-02-14', hours: 3 })
    expect(out).toMatch(/new page called Goals/)
    const page = useStore.getState().data.lists.find((l) => l.name === 'Goals')!
    expect(page.items?.[0]).toMatchObject({ type: 'goal', target: '2027-02-14', budget: 180 })
    await expect(call('create_goal', { name: 'plan the surprise' })).rejects.toThrow(/already a goal/)
    await call('create_goal', { name: 'Second goal' })
    expect(useStore.getState().data.lists.filter((l) => l.name === 'Goals')).toHaveLength(1)
  })

  it('takes the weekly time in hours, and sets a reward picture', async () => {
    await call('set_goal_budget', { goal: 'Pass B1', hours: 15 })
    expect(goalsPage().budget).toBe(900)
    await call('add_reward', { goal: 'Pass B1', title: 'Berlin' })
    await expect(call('edit_reward', { goal: 'Pass B1', reward: 'Berlin', picture: 'ftp://x' })).rejects.toThrow(/https/)
    await call('edit_reward', { goal: 'Pass B1', reward: 'Berlin', picture: 'https://images.test/berlin.jpg' })
    expect(kids().find((b) => b.type === 'reward')?.src).toBe('https://images.test/berlin.jpg')
  })

  it('adds and removes vision lines and pictures', async () => {
    await call('add_vision', { goal: 'Pass B1', line: 'Ordering coffee without thinking' })
    await call('add_vision', { goal: 'Pass B1', picture: 'https://images.test/berlin.jpg' })
    await expect(call('add_vision', { goal: 'Pass B1', picture: 'javascript:alert(1)' })).rejects.toThrow(/https/)
    await expect(call('add_vision', { goal: 'Pass B1' })).rejects.toThrow(/line or a picture/)
    expect(kids().filter((b) => b.vision)).toHaveLength(2)
    expect(await call('get_goal_board', { goal: 'Pass B1' })).toMatch(/Vision board: "Ordering coffee without thinking".*a picture/)
    await call('remove_vision', { goal: 'Pass B1', item: 'coffee' })
    expect(kids().filter((b) => b.vision).map((b) => b.src)).toEqual(['https://images.test/berlin.jpg'])
  })

  // AC-17
  it('puts a step into a phase and takes it out', async () => {
    await call('add_phase', { goal: 'Pass B1', name: 'Listening' })
    await call('add_items', { items: [{ text: 'Podcast', where: 'Monday' }] })
    await call('set_item_phase', { item: 'Podcast', goal: 'Pass B1', phase: 'Listening' })
    const phaseId = kids()[0].id
    expect(data().week.days.mon[0]).toMatchObject({ goalId: 'g1', phaseId })
    await call('set_item_phase', { item: 'Podcast', phase: 'none' })
    expect(data().week.days.mon[0].phaseId).toBeUndefined()
  })

  // AC-18, AC-20
  it('refuses a curriculum without agreement, writes one with it, and undoes it in one step', async () => {
    const phases = [{ name: 'Foundations', steps: [{ text: 'Verb drills', estimate: '30m' }] }, { name: 'Mock exams', steps: [{ text: 'Paper 1', estimate: '2h' }] }]
    await expect(call('apply_curriculum', { goal: 'Pass B1', phases, confirmed: false })).rejects.toThrow(/Not added/)
    expect(await call('apply_curriculum', { goal: 'Pass B1', phases, confirmed: true })).toMatch(/2 phases and 2 steps/)
    const [p1, s1, p2, s2] = kids()
    expect([p1.type, s1.phaseId, s1.minutes, p2.type, s2.phaseId]).toEqual(['phase', p1.id, 30, 'phase', p2.id])
    expect(s1.goalId).toBe('g1')
    await call('undo_last')
    expect(kids()).toEqual([])
  })

  // AC-19
  it('goal_context names the current phase and plan_goal files steps under it', async () => {
    await call('add_phase', { goal: 'Pass B1', name: 'Foundations' })
    expect(await call('goal_context', { goal: 'Pass B1' })).toMatch(/current phase, "Foundations"/)
    await call('plan_goal', { goal: 'Pass B1', confirmed: true, items: [{ text: 'Verb drills', where: 'Monday' }] })
    expect(data().week.days.mon[0].phaseId).toBe(kids()[0].id)
  })

  // AC-10
  it('proposes this week\'s steps without placing them', async () => {
    await call('apply_curriculum', { goal: 'Pass B1', confirmed: true, phases: [{ name: 'A', steps: [{ text: 'One' }, { text: 'Two' }] }] })
    const before = data().week
    expect(await call('propose_week_steps', { goal: 'Pass B1' })).toMatch(/One.*Two/)
    expect(data().week).toBe(before)
  })
})

describe('reward board tool guards', () => {
  beforeEach(() => {
    useStore.getState().addList('Goals', 'doc', { goals: true, items: [{ id: 'g1', type: 'goal', text: 'Pass B1' } as Block] })
  })
  it('accepts only an https cover', async () => {
    await expect(call('set_goal_target', { goal: 'Pass B1', cover: 'javascript:alert(1)' })).rejects.toThrow(/https/)
    await expect(call('set_goal_target', { goal: 'Pass B1', cover: 'https://x.test/a.jpg) url(https://evil' })).rejects.toThrow(/https/)
    await call('set_goal_target', { goal: 'Pass B1', cover: 'https://images.test/b1.jpg' })
    expect(page('Goals').items[0].src).toBe('https://images.test/b1.jpg')
  })
  it('caps steps per phase in a curriculum', async () => {
    const steps = Array.from({ length: 13 }, (_, i) => ({ text: `s${i}` }))
    await expect(call('apply_curriculum', { goal: 'Pass B1', confirmed: true, phases: [{ name: 'A', steps }] })).rejects.toThrow(/at most 12/)
  })
})

describe('reward board review fixes', () => {
  beforeEach(() => {
    useStore.getState().addList('Goals', 'doc', { goals: true, items: [{ id: 'g1', type: 'goal', text: 'Pass B1' } as Block] })
  })
  it('keeps rewards and phases out of waiting steps', async () => {
    await call('add_reward', { goal: 'Pass B1', title: 'Move abroad' })
    await call('add_phase', { goal: 'Pass B1', name: 'Foundations' })
    expect(await call('goal_context', { goal: 'Pass B1' })).toMatch(/Nothing is waiting under the goal/)
    expect(await call('get_goals')).not.toMatch(/waiting: .*Move abroad/)
  })
  it('refuses an impossible target date', async () => {
    await expect(call('set_goal_target', { goal: 'Pass B1', target: '2027-02-31' })).rejects.toThrow(/not a date/)
  })
  it('clears a phase from a step with no goal', async () => {
    await call('add_items', { items: [{ text: 'Loose', where: 'Monday' }] })
    useStore.getState().updateBlock({ kind: 'day', day: 'mon' }, data().week.days.mon[0].id, { phaseId: 'gone' })
    expect(await call('set_item_phase', { item: 'Loose', phase: 'none' })).toMatch(/no phase/)
    expect(data().week.days.mon[0].phaseId).toBeUndefined()
  })
})

describe('reward board tools, more', () => {
  beforeEach(() => {
    useStore.getState().addList('Goals', 'doc', { goals: true, items: [{ id: 'g1', type: 'goal', text: 'Pass B1' } as Block] })
  })
  it('draft_curriculum asks for a target when there is none, and gives working days when there is', async () => {
    expect(await call('draft_curriculum', { goal: 'Pass B1' })).toMatch(/No target date/)
    await call('set_goal_target', { goal: 'Pass B1', target: '2099-01-01' })
    expect(await call('draft_curriculum', { goal: 'Pass B1' })).toMatch(/working days/)
  })
  it('undoes a reward add and clears a target with none', async () => {
    await call('add_reward', { goal: 'Pass B1', title: 'Move abroad' })
    await call('undo_last')
    expect(page('Goals').items[0].children ?? []).toEqual([])
    await call('set_goal_target', { goal: 'Pass B1', target: '2099-01-01' })
    await call('set_goal_target', { goal: 'Pass B1', target: 'none' })
    expect(page('Goals').items[0].target).toBeUndefined()
  })
})

describe('hidden board children', () => {
  it('indent skips a goal\'s hidden phase and nests under the visible line above', () => {
    const s = useStore.getState()
    s.addList('Goals', 'doc', {
      goals: true,
      items: [{ id: 'g1', type: 'goal', text: 'G', children: [{ id: 'a', type: 'todo', text: 'A', done: false }, { id: 'p', type: 'phase', text: 'P' }, { id: 'b', type: 'todo', text: 'B', done: false }] } as Block],
    })
    const loc = { kind: 'list' as const, listId: page('Goals').id }
    useStore.getState().indentBlock(loc, 'b', 'g1')
    const kids = page('Goals').items[0].children!
    expect(kids.map((k) => k.id)).toEqual(['a', 'p'])
    expect(kids[0].children?.map((k) => k.id)).toEqual(['b'])
  })
})

describe('time and capacity tools', () => {
  beforeEach(() => {
    useStore.getState().addList('Goals', 'doc', { goals: true, items: [{ id: 'g1', type: 'goal', text: 'Pass B1' } as Block] })
  })
  // AC-78
  it('sets a budget and forecasts from it', async () => {
    await call('add_items', { items: [{ text: 'Paper', where: 'Monday', goal: 'Pass B1', estimate: '3h' }] })
    expect(await call('set_goal_budget', { goal: 'Pass B1', budget: '90m' })).toMatch(/1h30 a week/)
    expect(await call('forecast_goal', { goal: 'Pass B1' })).toMatch(/3h left over 1 open step[\s\S]*about 2 weeks/)
    await expect(call('set_goal_budget', { goal: 'Pass B1', budget: 'lots' })).rejects.toThrow(/not a length/)
  })
  it('sets weekday and weekend capacity', async () => {
    expect(await call('set_day_capacity', { weekday_hours: 6, weekend_hours: 3 })).toMatch(/weekdays 6h, weekend 3h/)
    expect(data().settings).toMatchObject({ dayHours: 6, weekendHours: 3 })
  })
  // AC-74, AC-78
  it('plan_goal refuses to overfill a day and names one with room', async () => {
    await call('set_day_capacity', { weekday_hours: 2 })
    await call('add_items', { items: [{ text: 'Busy', where: 'Monday', estimate: '90m' }] })
    await expect(call('plan_goal', { goal: 'Pass B1', confirmed: true, items: [{ text: 'Drills', where: 'Monday', estimate: '1h' }] })).rejects.toThrow(/Monday would be over its 2h\. Tuesday has room/)
    await call('plan_goal', { goal: 'Pass B1', confirmed: true, allow_overfill: true, items: [{ text: 'Drills', where: 'Monday', estimate: '1h' }] })
    expect(data().week.days.mon.map((b) => b.text)).toEqual(['Busy', 'Drills'])
  })
  // AC-31, AC-32
  it('sets goal times', async () => {
    expect(await call('set_goal_time', { days: 'weekdays', time: '18:30' })).toMatch(/Set goal time on weekdays: 18:30\.$/)
    await call('set_goal_time', { days: 'friday', time: '12:00' })
    await call('set_goal_time', { days: 'weekend', time: 'none' })
    expect(data().settings.goalTimes).toMatchObject({ mon: '18:30', fri: '12:00', weekend: '' })
  })
})

describe('daily tools', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 22, 19, 0)) // Tuesday evening
    useStore.getState().addList('Goals', 'doc', { goals: true, items: [{ id: 'g1', type: 'goal', text: 'Pass B1', target: '2027-03-01', children: [{ id: 'rw', type: 'reward', text: 'Move to Berlin' }] } as Block] })
  })
  afterEach(() => vi.useRealTimers())
  // AC-33, AC-36
  it('get_today shows today with rewards, smallest versions and the check-in', async () => {
    await call('add_items', { items: [{ text: 'Flashcards', where: 'today', goal: 'Pass B1' }] })
    const id = data().week.days.tue[0].id
    expect(await call('set_step_min', { item: id, min: '5 cards' })).toMatch(/also be done as: 5 cards/)
    const out = await call('get_today')
    expect(out).toMatch(/Flashcards.*smallest version: 5 cards.*→ Move to Berlin/)
    expect(out).toMatch(/Check-in is due/)
  })
  // AC-40, AC-43
  it('check_in records the mood, journals the note, and offers to move a step on a rough day', async () => {
    useStore.getState().addList('Journal', 'journal')
    await call('add_items', { items: [{ text: 'Mock paper', where: 'today', goal: 'Pass B1', estimate: '1h' }] })
    const out = await call('check_in', { mood: 'rough', note: 'Too tired' })
    expect(data().checkins?.['2026-12-22']).toEqual({ mood: 'rough' })
    expect(out).toMatch(/Wrote "Too tired" in the journal, linked to Pass B1/)
    expect(out).toMatch(/Offer: move "Mock paper" to Wednesday/)
    const j = data().lists.find((l) => l.kind === 'journal')!
    expect(j.entries![0].blocks.some((b) => b.goalId === 'g1')).toBe(true)
  })
  // AC-97
  it('a journal line can be linked to a goal and shows on its board read', async () => {
    useStore.getState().addList('Journal', 'journal')
    await call('add_journal_entry', { line: 'Ordered coffee in German', goal: 'Pass B1' })
    expect(await call('get_goal_board', { goal: 'Pass B1' })).toMatch(/Recent notes: 2026-12-22 "Ordered coffee in German"/)
  })
})

describe('assistant limits', () => {
  // AC-94
  it('will not delete a goal without confirmed', async () => {
    useStore.getState().addList('Goals', 'doc', { goals: true, items: [{ id: 'g1', type: 'goal', text: 'Pass B1' } as Block] })
    await expect(call('delete_item', { item: 'Pass B1', where: 'Goals' })).rejects.toThrow(/is a goal/)
    await call('delete_item', { item: 'Pass B1', where: 'Goals', confirmed: true })
    expect(data().lists.find((l) => l.name === 'Goals')!.items).toHaveLength(0)
  })
  it('will not delete a page of goals without confirmed', async () => {
    useStore.getState().addList('Goals', 'doc', { goals: true, items: [{ id: 'g1', type: 'goal', text: 'Pass B1' } as Block] })
    await expect(call('delete_page', { page: 'Goals' })).rejects.toThrow(/holds 1 goal/)
    await call('delete_page', { page: 'Goals', confirmed: true })
    expect(data().lists.some((l) => l.name === 'Goals')).toBe(false)
  })
})

describe('close_day check-in', () => {
  // AC-41
  it('asks for the mood, and records it when given', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 22, 19, 0))
    try {
      expect(await call('close_day', {})).toMatch(/No check-in yet: ask how the day went/)
      await call('close_day', { mood: 'ok', confirmed: true })
      expect(data().checkins?.['2026-12-22']).toEqual({ mood: 'ok' })
      // AC-41: the whole wrap-up is one undo step.
      const before = useStore.getState().historyLength()
      await call('close_day', { mood: 'great', confirmed: true })
      expect(useStore.getState().historyLength()).toBe(before + 1)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('goal status', () => {
  it('reaches, pauses and reopens a goal; the nearest goal skips reached and paused', async () => {
    useStore.getState().addList('Goals', 'doc', { goals: true, items: [{ id: 'g1', type: 'goal', text: 'Pass B1', target: '2099-01-01' } as Block, { id: 'g2', type: 'goal', text: 'Run 10k', target: '2099-06-01' } as Block] })
    const goalBlock = (id: string) => data().lists.find((l) => l.name === 'Goals')!.items.find((b) => b.id === id)!
    await call('set_goal_status', { goal: 'Pass B1', status: 'reached' })
    expect(goalBlock('g1').achieved).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(activeGoal(data(), '2026-12-21')?.id).toBe('g2')
    await call('set_goal_status', { goal: 'Run 10k', status: 'paused' })
    expect(activeGoal(data(), '2026-12-21')).toBeUndefined()
    await call('set_goal_status', { goal: 'Pass B1', status: 'active' })
    expect(goalBlock('g1').achieved).toBeUndefined()
    expect(activeGoal(data(), '2026-12-21')?.id).toBe('g1')
  })
})
