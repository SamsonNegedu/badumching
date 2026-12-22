import { GeminiLiveClient, functionDeclarations, uid, type ChatMessage, type LiveCallbacks } from './geminiLive'
import { MAX_ROUNDS, TextFirstClient, runPlannerTool, type TextBrain } from './textClient'

/** Gemini typing: generateContent on a small text model with the planner's tools. */

export const GEMINI_TEXT_MODEL = 'gemini-3.5-flash-lite'

interface Part {
  text?: string
  thought?: boolean
  functionCall?: { id?: string; name?: string; args?: Record<string, unknown> }
}
interface Content {
  role: 'user' | 'model'
  parts: unknown[]
}

export class GeminiBrain implements TextBrain {
  private contents: Content[] = []
  private instructions = ''
  private apiKey: string
  private fetcher: typeof fetch

  constructor(apiKey: string, fetcher: typeof fetch = (...a) => fetch(...a)) {
    this.apiKey = apiKey
    this.fetcher = fetcher
  }

  get started() {
    return this.contents.length > 0
  }

  reset() {
    this.contents = []
    this.instructions = ''
  }

  async ask(text: string, instructions: string, signal: AbortSignal, cb: LiveCallbacks): Promise<string> {
    // The first message's instructions carry the earlier turns; later ones keep them.
    if (!this.contents.length) this.instructions = instructions
    this.contents.push({ role: 'user', parts: [{ text }] })
    let last = ''
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const res = await this.fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_TEXT_MODEL}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: this.instructions }] }, contents: this.contents, tools: [{ functionDeclarations: functionDeclarations() }] }),
        signal,
      })
      const json = (await res.json().catch(() => ({}))) as { error?: { message?: string }; candidates?: { content?: { parts?: Part[] } }[] }
      if (!res.ok) throw new Error(json.error?.message ?? `Gemini answered ${res.status}.`)
      if (signal.aborted) return ''
      const parts = json.candidates?.[0]?.content?.parts ?? []
      // The model's turn goes back as it came, so its function calls (and their signatures) stay paired.
      this.contents.push({ role: 'model', parts })
      const reply = parts
        .filter((p) => p.text && !p.thought)
        .map((p) => p.text)
        .join(' ')
        .trim()
      if (reply) {
        cb.onMessage({ id: uid(), role: 'model', text: reply })
        last = reply
      }
      const calls = parts.filter((p) => p.functionCall?.name)
      if (!calls.length) return last || ' '
      const responses: unknown[] = []
      for (const { functionCall: fc } of calls) {
        const { result, error } = await runPlannerTool(fc!.name!, fc!.args ?? {}, cb)
        responses.push({ functionResponse: { ...(fc!.id ? { id: fc!.id } : {}), name: fc!.name, response: error ? { error: result } : { result } } })
      }
      this.contents.push({ role: 'user', parts: responses })
    }
    return ''
  }

}

/** Gemini for the panel: typing on the text model, the mic on a Live voice session. */
export class GeminiTextClient extends TextFirstClient {
  constructor(apiKey: string, cb: LiveCallbacks, history: () => ChatMessage[], fetcher?: typeof fetch) {
    super(cb, history, new GeminiBrain(apiKey, fetcher), (earlier) => new GeminiLiveClient(apiKey, cb, earlier))
  }
}
