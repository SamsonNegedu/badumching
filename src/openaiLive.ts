import { TOOL_SPECS, clipOutput } from './webmcp'
import { SEARCH_TOOL, searchWeb } from './webSearch'
import { useStore } from './store'
import { briefDescription } from './geminiText'
import { fromBase64, pcm16, systemInstruction, tap, toBase64, uid, type LiveCallbacks, type LiveClient } from './geminiLive'

/**
 * A Realtime API session with OpenAI, the same job as GeminiLiveClient: typed turns, microphone
 * audio and spoken replies over one WebSocket, acting through the planner's tool specs.
 *
 * Protocol: https://developers.openai.com/api/docs/guides/realtime-websocket (GA events).
 * The key rides in a WebSocket subprotocol, the browser's only way to send it; it is the
 * person's own key, kept on this device, as the Gemini key is.
 */

export const REALTIME_MODEL = 'gpt-realtime-2.1'
const RATE = 24000

type Json = Record<string, unknown>

/** Every planner tool as a Realtime function; the specs are plain JSON Schema already. */
function realtimeTools() {
  return [
    ...TOOL_SPECS.map((spec) => ({
      type: 'function',
      name: spec.name,
      description: briefDescription(spec.description),
      parameters: spec.inputSchema ?? { type: 'object', properties: {} },
    })),
    SEARCH_TOOL,
  ]
}

interface FunctionCallItem {
  type: string
  call_id?: string
  name?: string
  arguments?: string
}

export class OpenAIRealtimeClient implements LiveClient {
  private ws: WebSocket | null = null
  private ready = false
  private closing = false
  private queue: string[] = []

  private inputCtx: AudioContext | null = null
  private outputCtx: AudioContext | null = null
  private mic: MediaStream | null = null
  private processor: ScriptProcessorNode | null = null
  private micWanted = false
  private micTap: AnalyserNode | null = null
  private voiceTap: AnalyserNode | null = null

  private playing: AudioBufferSourceNode[] = []
  private nextStart = 0
  private muted = false
  private modelDraft = ''

  private apiKey: string
  private cb: LiveCallbacks
  private earlier: string

  constructor(apiKey: string, cb: LiveCallbacks, earlier = '') {
    this.apiKey = apiKey
    this.cb = cb
    this.earlier = earlier
  }

  get isReady() {
    return this.ready
  }
  get micAnalyser() {
    return this.micTap
  }
  get voiceAnalyser() {
    return this.voiceTap
  }

  connect() {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return
    this.closing = false
    this.cb.onStatus('connecting')
    this.outputContext()
    const ws = new WebSocket(`wss://api.openai.com/v1/realtime?model=${REALTIME_MODEL}`, ['realtime', `openai-insecure-api-key.${this.apiKey}`])
    this.ws = ws
    ws.onopen = () => this.send({ type: 'session.update', session: this.session() })
    ws.onmessage = (e) => void this.receive(e.data)
    ws.onerror = () => {
      /* the close event that follows carries the reason */
    }
    ws.onclose = (e) => {
      if (this.ws !== ws) return
      this.ws = null
      this.ready = false
      this.finishDraft()
      if (this.closing) return this.cb.onStatus('idle')
      const why = e.reason?.trim()
      this.system(why ? `The session ended: ${why}` : 'The session ended.')
      this.cb.onStatus(why ? 'error' : 'idle')
      this.stopMic()
    }
  }

  disconnect() {
    this.closing = true
    this.queue = []
    this.stopMic()
    this.stopPlayback()
    this.ws?.close(1000)
    this.ws = null
    this.ready = false
    void this.outputCtx?.close()
    this.outputCtx = null
    this.voiceTap = null
    this.cb.onStatus('idle')
  }

  setMuted(muted: boolean) {
    this.muted = muted
    if (muted) this.stopPlayback()
  }

  sendText(text: string) {
    const t = text.trim()
    if (!t) return
    this.cb.onMessage({ id: uid(), role: 'user', text: t })
    if (!this.ready || !this.ws) {
      this.queue.push(t)
      this.connect()
      return
    }
    this.stopPlayback()
    this.ask(t)
  }

  /** Tell the open session something said elsewhere (typed in the chat), without asking it to answer. */
  note(text: string) {
    if (!this.ready || !this.ws) return
    this.send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } })
  }

  async startMic() {
    this.micWanted = true
    this.connect()
    if (this.mic) return
    try {
      this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
    } catch (err) {
      this.micWanted = false
      this.system(`The microphone could not start: ${(err as Error).message}`)
      return
    }
    if (!this.micWanted) {
      this.mic.getTracks().forEach((t) => t.stop())
      this.mic = null
      return
    }
    // A 24 kHz context makes the browser resample the mic to the one PCM rate Realtime takes.
    this.inputCtx = new AudioContext({ sampleRate: RATE })
    const source = this.inputCtx.createMediaStreamSource(this.mic)
    this.micTap = tap(this.inputCtx)
    source.connect(this.micTap)
    this.processor = this.inputCtx.createScriptProcessor(2048, 1, 1)
    this.processor.onaudioprocess = (e) => {
      if (this.ready) this.send({ type: 'input_audio_buffer.append', audio: toBase64(pcm16(e.inputBuffer.getChannelData(0))) })
    }
    source.connect(this.processor)
    this.processor.connect(this.inputCtx.destination)
    this.cb.onMicChange(true)
  }

  stopMic() {
    this.micWanted = false
    if (!this.mic && !this.inputCtx) return
    this.processor?.disconnect()
    this.processor = null
    this.micTap = null
    this.mic?.getTracks().forEach((t) => t.stop())
    this.mic = null
    void this.inputCtx?.close()
    this.inputCtx = null
    this.cb.onMicChange(false)
  }

  /* ————— session ————— */

  private session() {
    const pcm = { type: 'audio/pcm', rate: RATE }
    return {
      type: 'realtime',
      instructions: systemInstruction(this.earlier),
      tools: realtimeTools(),
      tool_choice: 'auto',
      audio: {
        input: { format: pcm, transcription: { model: 'gpt-transcribe' }, turn_detection: { type: 'server_vad' } },
        output: { format: pcm, voice: 'marin' },
      },
    }
  }

  private ask(text: string) {
    this.send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } })
    this.send({ type: 'response.create' })
  }

  private send(payload: unknown) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(payload))
  }

  private system(text: string) {
    this.cb.onMessage({ id: uid(), role: 'system', text })
  }

  /* ————— incoming ————— */

  private async receive(raw: unknown) {
    let msg: Json
    try {
      msg = JSON.parse(raw instanceof Blob ? await raw.text() : String(raw))
    } catch {
      return
    }
    switch (msg.type) {
      case 'session.updated':
        if (!this.ready) {
          this.ready = true
          this.cb.onStatus('ready')
          for (const t of this.queue.splice(0)) this.ask(t)
        }
        return
      case 'input_audio_buffer.speech_started':
        // Talked over: what was said so far stays in the log, the rest of the voice stops.
        this.stopPlayback()
        this.finishDraft()
        return
      case 'conversation.item.input_audio_transcription.completed': {
        const t = String(msg.transcript ?? '').trim()
        if (t) this.cb.onMessage({ id: uid(), role: 'user', text: t })
        return
      }
      case 'response.output_audio.delta':
        this.play(String(msg.delta ?? ''))
        return
      case 'response.output_audio_transcript.delta':
      case 'response.output_text.delta':
        this.modelDraft += String(msg.delta ?? '')
        this.cb.onModelDraft(this.modelDraft)
        return
      case 'response.done': {
        this.finishDraft()
        const out = ((msg.response as Json | undefined)?.output ?? []) as FunctionCallItem[]
        const calls = out.filter((o) => o.type === 'function_call' && o.call_id && o.name)
        if (calls.length) await this.runTools(calls)
        return
      }
      case 'error': {
        const e = msg.error as { message?: string } | undefined
        this.system(`OpenAI: ${e?.message ?? 'something went wrong.'}`)
        if (!this.ready) this.cb.onStatus('error')
        return
      }
    }
  }

  private finishDraft() {
    const t = this.modelDraft.trim()
    this.modelDraft = ''
    this.cb.onModelDraft('')
    if (t) this.cb.onMessage({ id: uid(), role: 'model', text: t })
  }

  /* ————— tools ————— */

  private async runTools(calls: FunctionCallItem[]) {
    for (const { call_id, name = '', arguments: argText } of calls) {
      const spec = TOOL_SPECS.find((s) => s.name === name)
      const before = useStore.getState().historySerial()
      let result: string
      let error = false
      try {
        const args = argText ? (JSON.parse(argText) as Json) : {}
        if (name === SEARCH_TOOL.name) result = clipOutput(await searchWeb(this.apiKey, String(args.query ?? '')))
        else if (!spec) throw new Error(`No tool called "${name}".`)
        else result = clipOutput(String(await spec.execute(args)))
      } catch (err) {
        result = (err as Error).message || String(err)
        error = true
      }
      const history = useStore.getState().historySerial()
      this.cb.onMessage({ id: uid(), role: 'tool', text: result, tool: { name, error, changed: useStore.getState().historySince(before) > 0, history } })
      this.send({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id, output: JSON.stringify(error ? { error: result } : { result }) } })
    }
    this.send({ type: 'response.create' })
  }

  /* ————— playback ————— */

  private outputContext(): AudioContext {
    if (!this.outputCtx) {
      this.outputCtx = new AudioContext({ sampleRate: RATE })
      this.voiceTap = tap(this.outputCtx)
      this.voiceTap.connect(this.outputCtx.destination)
    }
    if (this.outputCtx.state === 'suspended') void this.outputCtx.resume()
    return this.outputCtx
  }

  private play(b64: string) {
    if (this.muted || !b64) return
    const ctx = this.outputContext()
    const samples = fromBase64(b64)
    if (!samples.length) return
    const buffer = ctx.createBuffer(1, samples.length, RATE)
    buffer.getChannelData(0).set(samples)
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.connect(this.voiceTap ?? ctx.destination)
    const at = Math.max(this.nextStart, ctx.currentTime + 0.02)
    source.start(at)
    this.nextStart = at + buffer.duration
    this.playing.push(source)
    source.onended = () => {
      this.playing = this.playing.filter((s) => s !== source)
    }
  }

  private stopPlayback() {
    for (const s of this.playing) {
      try {
        s.stop()
      } catch {
        /* not started or already done */
      }
    }
    this.playing = []
    this.nextStart = 0
  }
}
