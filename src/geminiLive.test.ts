import { describe, expect, it } from 'vitest'
import { ASSISTANT_FLOWS } from './geminiLive'
import { TOOL_SPECS } from './webmcp'

describe('assistant flows', () => {
  // AC-86..AC-91, AC-93, AC-94
  it('names only tools that exist, and covers each flow', () => {
    const text = ASSISTANT_FLOWS.join('\n')
    const named = [...text.matchAll(/\b([a-z]+_[a-z_]+)\b/g)].map((m) => m[1])
    const tools = new Set(TOOL_SPECS.map((t) => t.name))
    expect(named.filter((n) => !tools.has(n))).toEqual([])
    for (const t of ['check_in', 'forecast_goal', 'get_items', 'plan_goal', 'set_goal_target', 'draft_curriculum', 'apply_curriculum', 'get_review', 'undo_last']) expect(text).toContain(t)
    expect(text).toMatch(/Never change goal times, delete a goal/)
  })
})
