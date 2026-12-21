import { describe, expect, it, vi } from 'vitest'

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
vi.mock('./openaiLive', () => ({ OpenAIRealtimeClient: class {} }))

import type { ChatMessage, LiveCallbacks } from './geminiLive'
import { OpenAITextClient } from './openaiText'

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response

describe('OpenAITextClient', () => {
  it('runs planner tools the text model asks for, then shows its reply', async () => {
    const log: ChatMessage[] = []
    const cb: LiveCallbacks = { onStatus: () => {}, onMessage: (m) => log.push(m), onModelDraft: () => {}, onUserDraft: () => {}, onMicChange: () => {} }
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(ok({ id: 'r1', output: [{ type: 'function_call', call_id: 'c1', name: 'get_goals', arguments: '{}' }] }))
      .mockResolvedValueOnce(ok({ id: 'r2', output: [{ type: 'message', content: [{ type: 'output_text', text: 'You have no goals yet.' }] }] }))
    const prior: ChatMessage[] = [{ id: 'a', role: 'user', text: 'Earlier question' }]
    const c = new OpenAITextClient('sk-test', cb, () => prior, fetcher as unknown as typeof fetch)
    c.sendText('What are my goals?')
    await vi.waitFor(() => expect(log.at(-1)?.role).toBe('model'))
    expect(log.map((m) => m.role)).toEqual(['user', 'tool', 'model'])
    const first = JSON.parse(String(fetcher.mock.calls[0][1].body))
    expect(first.model).toBe('gpt-6-luna')
    expect(first.tools).toContainEqual({ type: 'web_search' })
    expect(first.instructions).toMatch(/Earlier question/)
    const second = JSON.parse(String(fetcher.mock.calls[1][1].body))
    expect(second.previous_response_id).toBe('r1')
    expect(second.input[0]).toMatchObject({ type: 'function_call_output', call_id: 'c1' })
  })

  it('says when OpenAI refuses', async () => {
    const log: ChatMessage[] = []
    const cb: LiveCallbacks = { onStatus: () => {}, onMessage: (m) => log.push(m), onModelDraft: () => {}, onUserDraft: () => {}, onMicChange: () => {} }
    const fetcher = vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({ error: { message: 'bad key' } }) })
    new OpenAITextClient('k', cb, () => [], fetcher as unknown as typeof fetch).sendText('hi')
    await vi.waitFor(() => expect(log.at(-1)?.text).toMatch(/bad key/))
  })
})
