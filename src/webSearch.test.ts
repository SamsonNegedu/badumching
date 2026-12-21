import { describe, expect, it, vi } from 'vitest'
import { searchWeb } from './webSearch'

const reply = (body: unknown, ok = true) => vi.fn(async () => ({ ok, status: ok ? 200 : 401, json: async () => body }) as Response)

describe('searchWeb', () => {
  it('sends the question with web_search and returns the answer with its sources', async () => {
    const f = reply({
      output: [
        { type: 'web_search_call' },
        { type: 'message', content: [{ type: 'output_text', text: 'Most UK MSc dissertations are due in early September.', annotations: [{ type: 'url_citation', url: 'https://a.test', title: 'A' }, { type: 'url_citation', url: 'https://a.test', title: 'A' }] }] },
      ],
    })
    const out = await searchWeb('sk-test', 'When are MSc dissertations due?', f)
    expect(out).toBe('Most UK MSc dissertations are due in early September.\nSources: A (https://a.test)')
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.openai.com/v1/responses')
    expect(JSON.parse(String(init.body)).tools).toEqual([{ type: 'web_search' }])
  })

  it('explains failures and empty questions', async () => {
    await expect(searchWeb('k', '  ', reply({}))).rejects.toThrow(/what to search/)
    await expect(searchWeb('k', 'x', reply({ error: { message: 'bad key' } }, false))).rejects.toThrow(/failed: bad key/)
    await expect(searchWeb('k', 'x', reply({ output: [] }))).rejects.toThrow(/nothing/)
  })
})
