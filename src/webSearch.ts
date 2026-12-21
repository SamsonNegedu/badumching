/**
 * Web search for the OpenAI voice session, which has no built-in search: the question goes to the
 * Responses API with its hosted web_search tool, and a short answer with sources comes back.
 * Each call is a paid request on the user's own key.
 */

export const SEARCH_MODEL = 'gpt-6-luna'

export const SEARCH_TOOL = {
  type: 'function',
  name: 'search_web',
  description:
    'Search the web for facts the planner cannot know: dates, deadlines, opening hours, prices, how long something usually takes. Each search costs the user a little, so use it only when the answer needs current or outside facts.',
  parameters: {
    type: 'object',
    properties: { query: { type: 'string', description: 'The question, in plain words.' } },
    required: ['query'],
  },
} as const

interface Part {
  type?: string
  text?: string
  annotations?: { type?: string; url?: string; title?: string }[]
}

/** Ask the web; returns the answer and up to three sources, or throws with a reason to say aloud. */
export async function searchWeb(apiKey: string, query: string, fetcher: typeof fetch = fetch): Promise<string> {
  const q = query.trim()
  if (!q) throw new Error('Say what to search for.')
  const res = await fetcher('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: SEARCH_MODEL,
      tools: [{ type: 'web_search' }],
      input: `${q}\n\nAnswer in two or three short sentences, to be read aloud.`,
    }),
  })
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string }; output?: { type?: string; content?: Part[] }[] }
  if (!res.ok) throw new Error(`The web search failed: ${body.error?.message ?? res.status}.`)
  const parts = (body.output ?? []).filter((o) => o.type === 'message').flatMap((o) => o.content ?? []).filter((p) => p.type === 'output_text')
  const text = parts.map((p) => p.text ?? '').join(' ').trim()
  if (!text) throw new Error('The web search found nothing to say.')
  const seen = new Set<string>()
  const sources = parts
    .flatMap((p) => p.annotations ?? [])
    .filter((a) => a.type === 'url_citation' && a.url && !seen.has(a.url) && seen.add(a.url))
    .slice(0, 3)
    .map((a) => `${a.title ?? a.url} (${a.url})`)
  return sources.length ? `${text}\nSources: ${sources.join('; ')}` : text
}
