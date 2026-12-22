import { uid, type ChatMessage, type LiveCallbacks } from './geminiLive'
import { briefDescription } from './geminiText'
import { OpenAIRealtimeClient } from './openaiLive'
import { MAX_ROUNDS, TextFirstClient, runPlannerTool, type TextBrain } from './textClient'
import { TOOL_SPECS } from './webmcp'
import { SEARCH_MODEL } from './webSearch'

/** OpenAI typing: the Responses API on a small text model, with OpenAI's own web search. */

export const TEXT_MODEL = SEARCH_MODEL

interface OutputItem {
  type?: string
  call_id?: string
  name?: string
  arguments?: string
  content?: { type?: string; text?: string }[]
}

function textTools() {
  return [
    ...TOOL_SPECS.map((spec) => ({ type: 'function', name: spec.name, description: briefDescription(spec.description), parameters: spec.inputSchema ?? { type: 'object', properties: {} }, strict: false })),
    { type: 'web_search' },
  ]
}

export class OpenAIBrain implements TextBrain {
  private previousId: string | null = null
  private apiKey: string
  private fetcher: typeof fetch

  constructor(apiKey: string, fetcher: typeof fetch = (...a) => fetch(...a)) {
    this.apiKey = apiKey
    this.fetcher = fetcher
  }

  get started() {
    return !!this.previousId
  }

  reset() {
    this.previousId = null
  }

  async ask(text: string, instructions: string, signal: AbortSignal, cb: LiveCallbacks): Promise<string> {
    let input: unknown[] = [{ role: 'user', content: text }]
    let last = ''
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const body: Record<string, unknown> = { model: TEXT_MODEL, instructions, tools: textTools(), input }
      if (this.previousId) body.previous_response_id = this.previousId
      const res = await this.fetcher('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify(body),
        signal,
      })
      const json = (await res.json().catch(() => ({}))) as { id?: string; error?: { message?: string }; output?: OutputItem[] }
      if (!res.ok) throw new Error(json.error?.message ?? `OpenAI answered ${res.status}.`)
      if (signal.aborted) return ''
      this.previousId = json.id ?? null
      const output = json.output ?? []
      const reply = output
        .filter((o) => o.type === 'message')
        .flatMap((o) => o.content ?? [])
        .filter((c) => c.type === 'output_text')
        .map((c) => c.text ?? '')
        .join(' ')
        .trim()
      if (reply) {
        cb.onMessage({ id: uid(), role: 'model', text: reply })
        last = reply
      }
      const calls = output.filter((o) => o.type === 'function_call' && o.call_id && o.name)
      if (!calls.length) return last || ' '
      input = []
      for (const c of calls) {
        const { result, error } = await runPlannerTool(c.name!, c.arguments, cb)
        input.push({ type: 'function_call_output', call_id: c.call_id, output: JSON.stringify(error ? { error: result } : { result }) })
      }
    }
    return ''
  }
}

/** OpenAI for the panel: typing on the text model, the mic on a Realtime voice session. */
export class OpenAITextClient extends TextFirstClient {
  constructor(apiKey: string, cb: LiveCallbacks, history: () => ChatMessage[], fetcher?: typeof fetch) {
    super(cb, history, new OpenAIBrain(apiKey, fetcher), (earlier) => new OpenAIRealtimeClient(apiKey, cb, earlier))
  }
}
