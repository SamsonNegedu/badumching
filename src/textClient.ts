import { earlierTurns, systemInstruction, uid, type ChatMessage, type LiveCallbacks, type LiveClient } from './geminiLive'
import { useStore } from './store'
import { TOOL_SPECS, clipOutput } from './webmcp'

/**
 * Typing kept cheap: typed messages go to a small text model through a `TextBrain`; only the
 * microphone opens a voice session, which is told what was said so far and hears about typed turns
 * while it is open. The panel sees one client either way.
 */

type Json = Record<string, unknown>
export const MAX_ROUNDS = 8

/** A voice session that can be told about typed turns. */
export interface VoiceSession extends LiveClient {
  note(text: string): void
}

/** One text model: answers a typed message, running planner tools as it asks for them. */
export interface TextBrain {
  /** Forget the conversation so far. */
  reset(): void
  /** Whether this conversation has started (earlier turns are sent only on the first message). */
  readonly started: boolean
  ask(text: string, instructions: string, signal: AbortSignal, cb: LiveCallbacks): Promise<string>
}

/** The system instruction, for replies read on screen rather than spoken. */
export const textInstruction = (earlier: string) => systemInstruction(earlier).replace('Replies are spoken aloud', 'Replies are read on screen')

/** One planner tool call, logged as a receipt like the voice sessions do. */
export async function runPlannerTool(name: string, args: Json | string | undefined, cb: LiveCallbacks): Promise<{ result: string; error: boolean }> {
  const spec = TOOL_SPECS.find((s) => s.name === name)
  const before = useStore.getState().historySerial()
  let result: string
  let error = false
  try {
    if (!spec) throw new Error(`No tool called "${name}".`)
    const parsed = typeof args === 'string' ? (args ? (JSON.parse(args) as Json) : {}) : (args ?? {})
    result = clipOutput(String(await spec.execute(parsed)))
  } catch (err) {
    result = (err as Error).message || String(err)
    error = true
  }
  const history = useStore.getState().historySerial()
  cb.onMessage({ id: uid(), role: 'tool', text: result, tool: { name, error, changed: useStore.getState().historySince(before) > 0, history } })
  return { result, error }
}

export class TextFirstClient implements LiveClient {
  private cb: LiveCallbacks
  private history: () => ChatMessage[]
  private brain: TextBrain
  private makeVoice: (earlier: string) => VoiceSession
  private voice: VoiceSession | null = null
  private abort: AbortController | null = null
  private muted = false

  constructor(cb: LiveCallbacks, history: () => ChatMessage[], brain: TextBrain, makeVoice: (earlier: string) => VoiceSession) {
    this.cb = cb
    this.history = history
    this.brain = brain
    this.makeVoice = makeVoice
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
    this.brain.reset()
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
    const earlier = this.brain.started ? '' : earlierTurns(this.history())
    this.cb.onMessage({ id: uid(), role: 'user', text: t })
    void this.ask(t, earlier)
  }

  async startMic() {
    // A voice session that has ended starts again knowing everything said since, typed or spoken.
    if (this.voice && !this.voice.isReady) {
      this.voice.disconnect()
      this.voice = null
    }
    if (!this.voice) {
      this.voice = this.makeVoice(earlierTurns(this.history()))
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
    try {
      const reply = await this.brain.ask(text, textInstruction(earlier), abort.signal, this.cb)
      if (abort.signal.aborted) return
      if (reply) this.voice?.note(`(Typed in the chat while you were connected; no need to answer.) Them: ${text}\nYou replied: ${reply}`)
      else this.cb.onMessage({ id: uid(), role: 'system', text: 'Stopped after many tool calls in a row. Ask again to carry on.' })
    } catch (err) {
      if (abort.signal.aborted) return
      this.cb.onMessage({ id: uid(), role: 'system', text: `Couldn't reach the assistant: ${(err as Error).message}` })
      this.cb.onStatus('error')
    }
  }
}
