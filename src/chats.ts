import type { ChatMessage } from './geminiLive'

/**
 * The assistant's saved conversations, in this browser only: one is open, the others can be switched
 * to, renamed or deleted. Receipts lose their Undo once saved, since undo history does not survive.
 */

export interface Chat {
  id: string
  /** Set by the person; otherwise the first thing they said names it. */
  title?: string
  updated: number
  messages: ChatMessage[]
}
export interface ChatStore {
  current: string
  chats: Chat[]
}

export const CHATS_KEY = 'badumching.assistant.chats'
/** The single conversation kept before there were several. */
const OLD_KEY = 'badumching.assistant.chat'
export const MAX_CHATS = 30
export const MAX_MESSAGES = 200

export const newChat = (now = Date.now()): Chat => ({ id: Math.random().toString(36).slice(2, 10), updated: now, messages: [] })

const settle = (messages: ChatMessage[]) => messages.map((m) => (m.tool ? { ...m, tool: { ...m.tool, changed: false } } : m))

export function loadChats(storage: Pick<Storage, 'getItem' | 'removeItem'> = localStorage): ChatStore {
  try {
    const saved = JSON.parse(storage.getItem(CHATS_KEY) ?? 'null') as ChatStore | null
    if (saved && Array.isArray(saved.chats) && saved.chats.length) {
      const chats = saved.chats.map((c) => ({ ...c, messages: settle(c.messages ?? []) }))
      return { current: chats.some((c) => c.id === saved.current) ? saved.current : chats[0].id, chats }
    }
    const old = JSON.parse(storage.getItem(OLD_KEY) ?? '[]') as ChatMessage[]
    if (Array.isArray(old) && old.length) {
      const chat = { ...newChat(), messages: settle(old) }
      return { current: chat.id, chats: [chat] }
    }
  } catch {
    // Unreadable: start over.
  }
  const chat = newChat()
  return { current: chat.id, chats: [chat] }
}

/** What is kept: empty chats other than the open one are dropped, then the newest first, capped. */
export function tidy(store: ChatStore): ChatStore {
  const chats = store.chats
    .filter((c) => c.messages.length || c.id === store.current)
    .map((c) => ({ ...c, messages: c.messages.slice(-MAX_MESSAGES) }))
    .sort((a, b) => b.updated - a.updated)
    .slice(0, MAX_CHATS)
  if (!chats.some((c) => c.id === store.current)) chats.unshift(store.chats.find((c) => c.id === store.current) ?? newChat())
  return { current: store.current, chats }
}

export function saveChats(store: ChatStore, storage: Pick<Storage, 'setItem' | 'removeItem'> = localStorage) {
  try {
    storage.setItem(CHATS_KEY, JSON.stringify(tidy(store)))
    storage.removeItem(OLD_KEY)
  } catch {
    // Storage full or blocked: the chats just aren't kept.
  }
}

/** A chat's name: its own title, or its first message cut short. */
export function chatTitle(chat: Chat): string {
  if (chat.title?.trim()) return chat.title.trim()
  const first = chat.messages.find((m) => m.role === 'user')?.text.replace(/\s+/g, ' ').trim()
  if (!first) return 'New chat'
  return first.length > 48 ? first.slice(0, 47).trimEnd() + '…' : first
}

/** When a chat was last used, said briefly. */
export function chatWhen(updated: number, now = Date.now()): string {
  const mins = Math.round((now - updated) / 60000)
  if (mins < 1) return 'now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.round(hours / 24)
  if (days < 7) return `${days}d ago`
  return new Date(updated).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}
