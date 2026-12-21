import { describe, expect, it } from 'vitest'
import { earlierTurns, type ChatMessage } from './geminiLive'

const m = (role: ChatMessage['role'], text: string): ChatMessage => ({ id: text, role, text })

describe('earlierTurns', () => {
  it('is empty with nothing said', () => {
    expect(earlierTurns([m('tool', 'Added 1 item.')])).toBe('')
  })

  it('keeps the last spoken turns, without tool receipts', () => {
    const out = earlierTurns([m('user', 'first'), m('model', 'one'), m('tool', 'Added 1 item.'), m('user', 'what\nabout Saturday?')], 2)
    expect(out).toMatch(/connection was restarted/)
    expect(out).not.toMatch(/first|Added/)
    expect(out.split('\n').slice(1)).toEqual(['You: one', 'Them: what about Saturday?'])
  })
})
