import { earlierTurns, systemInstruction, uid, type ChatMessage, type LiveCallbacks, type LiveClient } from './geminiLive'
import { OpenAIRealtimeClient } from './openaiLive'
import { useStore } from './store'
import { TOOL_SPECS, clipOutput } from './webmcp'
import { SEARCH_MODEL } from './webSearch'

/**
 * OpenAI with typing kept cheap: typed messages go to the Responses API on a small text model, with
 * OpenAI's own web search; only the microphone opens a Realtime voice session, which is told what
 * was said so far. The panel sees one client either way.
 */

export const TEXT_MODEL = SEARCH_MODEL
const MAX_ROUNDS = 8

type Json = Record<string, unknown>
interface OutputItem {
  type?: string
  call_id?: string
  name?: string
  arguments?: string
  content?: { type?: string; text?: string }[]
}

function textTools() {
  return [
    ...TOOL_SPECS.map((spec) => ({ type: 'function', name: spec.name, description: spec.description, parameters: spec.inputSchema ?? { type: 'object', properties: {} }, strict: false })),
    { type: 'web_search' },
  ]
}

/** One planner tool call, logged as a receipt like the voice sessions do. */
export async function runPlannerTool(name: string, argText: string | undefined, cb: LiveCallbacks): Promise<{ result: string; error: boolean }> {
  const spec = TOOL_SPECS.find((s) => s.name === name)
  const before = useStore.getState().historySerial()
  let result: string
  let error = false
  try {
    if (!spec) throw new Error(`No tool called "${name}".`)
    const args = argText ? (JSON.parse(argText) as Json) : {}
    result = clipOutput(String(await spec.execute(args)))
  } catch (err) {
    result = (err as Error).message || String(err)
    error = true
  }
  const history = useStore.getState().historySerial()
  cb.onMessage({ id: uid(), role: 'tool', text: result, tool: { name, error, changed: useStore.getState().historySince(before) > 0, history } })
  return { result, error }
}

export class OpenAITextClient implements LiveClient {
  private apiKey: string
  private cb: LiveCallbacks
  private history: () => ChatMessage[]
  private fetcher: typeof fetch
  private previousId: string | null = null
  private voice: OpenAIRealtimeClient | null = null
  private abort: AbortController | null = null
  private muted = false

  constructor(apiKey: string, cb: LiveCallbacks, history: () => ChatMessage[], fetcher: typeof fetch = (...a) => fetch(...a)) {
    this.apiKey = apiKey
    this.cb = cb
    this.history = history
    this.fetcher = fetcher
  }

  get isReady() {
    return true
  }
  get micAnalyser() {
    return this.voice?.micAnalyser ?? null
  }
  get voiceAnalyser() {
    return this.voice?.voiceAnalyser ?? null
  }

  connect() {
    this.cb.onStatus('ready')
  }

  disconnect() {
    this.abort?.abort()
    this.abort = null
    this.previousId = null
    this.voice?.disconnect()
    this.voice = null
    this.cb.onStatus('idle')
  }

  setMuted(muted: boolean) {
    this.muted = muted
    this.voice?.setMuted(muted)
  }

  sendText(text: string) {
    const t = text.trim()
    if (!t) return
    // Earlier turns are read before this one is logged, so it is not counted twice.
    const earlier = this.previousId ? '' : earlierTurns(this.history())
    this.cb.onMessage({ id: uid(), role: 'user', text: t })
    void this.ask(t, earlier)
  }

  async startMic() {
    if (!this.voice) {
      this.voice = new OpenAIRealtimeClient(this.apiKey, this.cb, earlierTurns(this.history()))
      this.voice.setMuted(this.muted)
    }
    await this.voice.startMic()
  }

  stopMic() {
    this.voice?.stopMic()
  }

  private async ask(text: string, earlier: string) {
    this.abort?.abort()
    const abort = new AbortController()
    this.abort = abort
    this.cb.onStatus('ready')
    let input: unknown[] = [{ role: 'user', content: text }]
    try {
      for (let round = 0; round < MAX_ROUNDS; round++) {
        const body: Json = { model: TEXT_MODEL, instructions: systemInstruction(earlier).replace('Replies are spoken aloud', 'Replies are read on screen'), tools: textTools(), input }
        if (this.previousId) body.previous_response_id = this.previousId
        const res = await this.fetcher('https://api.openai.com/v1/responses', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` },
          body: JSON.stringify(body),
          signal: abort.signal,
        })
        const json = (await res.json().catch(() => ({}))) as { id?: string; error?: { message?: string }; output?: OutputItem[] }
        if (!res.ok) throw new Error(json.error?.message ?? `OpenAI answered ${res.status}.`)
        if (abort.signal.aborted) return
        this.previousId = json.id ?? null
        const output = json.output ?? []
        const reply = output
          .filter((o) => o.type === 'message')
          .flatMap((o) => o.content ?? [])
          .filter((c) => c.type === 'output_text')
          .map((c) => c.text ?? '')
          .join(' ')
          .trim()
        if (reply) this.cb.onMessage({ id: uid(), role: 'model', text: reply })
        const calls = output.filter((o) => o.type === 'function_call' && o.call_id && o.name)
        if (!calls.length) return
        input = []
        for (const c of calls) {
          const { result, error } = await runPlannerTool(c.name!, c.arguments, this.cb)
          input.push({ type: 'function_call_output', call_id: c.call_id, output: JSON.stringify(error ? { error: result } : { result }) })
        }
      }
      this.cb.onMessage({ id: uid(), role: 'system', text: 'Stopped after many tool calls in a row. Ask again to carry on.' })
    } catch (err) {
      if (abort.signal.aborted) return
      this.cb.onMessage({ id: uid(), role: 'system', text: `Couldn't reach OpenAI: ${(err as Error).message}` })
      this.cb.onStatus('error')
    }
  }
}
