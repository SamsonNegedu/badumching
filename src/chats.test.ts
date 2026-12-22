import { describe, expect, it } from 'vitest'
import { CHATS_KEY, MAX_CHATS, chatTitle, chatWhen, loadChats, saveChats, tidy, type Chat } from './chats'
import type { ChatMessage } from './geminiLive'

const mem = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m }
}
const msg = (role: ChatMessage['role'], text: string): ChatMessage => ({ id: text, role, text })
const chat = (id: string, updated: number, texts: string[] = []): Chat => ({ id, updated, messages: texts.map((t) => msg('user', t)) })

describe('chats', () => {
  it('moves the single old conversation into the first chat, and receipts lose Undo', () => {
    const s = mem()
    s.setItem('badumching.assistant.chat', JSON.stringify([msg('user', 'hi'), { id: 't', role: 'tool', text: 'done', tool: { name: 'x', error: false, changed: true, history: 3 } }]))
    const store = loadChats(s)
    expect(store.chats).toHaveLength(1)
    expect(store.chats[0].messages[1].tool?.changed).toBe(false)
    saveChats(store, s)
    expect(s.getItem('badumching.assistant.chat')).toBeNull()
    expect(loadChats(s).chats[0].messages[0].text).toBe('hi')
  })

  it('keeps the open chat even when empty, drops other empty ones, newest first, capped', () => {
    const many = Array.from({ length: MAX_CHATS + 5 }, (_, i) => chat(`c${i}`, i, ['x']))
    const out = tidy({ current: 'open', chats: [...many, chat('blank', 999), chat('open', 0)] })
    expect(out.chats.some((c) => c.id === 'blank')).toBe(false)
    expect(out.chats.some((c) => c.id === 'open')).toBe(true)
    expect(out.chats.length).toBeLessThanOrEqual(MAX_CHATS + 1)
    expect(out.chats.find((c) => c.id !== 'open')!.updated).toBe(MAX_CHATS + 4)
  })

  it('falls back to the first chat when the open one is missing', () => {
    const s = mem()
    s.setItem(CHATS_KEY, JSON.stringify({ current: 'gone', chats: [chat('a', 1, ['x'])] }))
    expect(loadChats(s).current).toBe('a')
  })

  it('names and dates chats briefly', () => {
    expect(chatTitle(chat('a', 0))).toBe('New chat')
    expect(chatTitle({ ...chat('a', 0, ['plan the surprise engagement in Berlin with gold and ivory decor please']) })).toMatch(/…$/)
    expect(chatTitle({ ...chat('a', 0, ['x']), title: ' Mine ' })).toBe('Mine')
    expect(chatWhen(1000, 1000)).toBe('now')
    expect(chatWhen(0, 3 * 3600000)).toBe('3h ago')
  })
})
