import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useStore } from '../store'
import { ASK_EVENT, type ChatMessage, type LiveCallbacks, type LiveClient, type LiveStatus } from '../geminiLive'
import { OpenAITextClient } from '../openaiText'
import { chatTitle, chatWhen, loadChats, newChat, saveChats, type ChatStore } from '../chats'
import { GeminiTextClient } from '../geminiTextClient'
import { voiceModel } from '../voice'
import { AssistantSettings } from './AssistantSettings'
import { Orb, type OrbMode } from './Orb'
import { useDismiss } from './dismiss'
import { isEnter } from '../keys'

/** Things to try, each one a tool the page offers. */
const TRY = [
  'What do we have on for today?',
  'Let’s add prep time for my meetings each day this week',
  'Which goals got nothing this week?',
  'Close out my day',
  'Create a workback from my board, two months from now',
]

function Icon({ d, size = 16, weight = 1.5 }: { d: ReactNode; size?: number; weight?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {d}
    </svg>
  )
}
const MIC = (
  <>
    <rect x="5.5" y="1.5" width="5" height="8.5" rx="2.5" />
    <path d="M3 7.5a5 5 0 0 0 10 0M8 12.5v2M5.5 14.5h5" />
  </>
)
const CLOSE = <path d="M4 4l8 8M12 4l-8 8" />
const RETURN = <path d="M13 3v5a2 2 0 0 1-2 2H4M6.5 7.5 4 10l2.5 2.5" />
const MORE = (
  <>
    <circle cx="3" cy="8" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="13" cy="8" r="1.4" fill="currentColor" stroke="none" />
  </>
)

/** A small glyph for what a tool did, read off the first word of its report. */
function receiptGlyph(line: string): ReactNode {
  if (/^(Added|Created|Planned|Set up|Scheduled)/.test(line)) return <path d="M8 3v10M3 8h10" />
  if (/^Moved/.test(line)) return <path d="M2.5 8h11M9.5 4l4 4-4 4" />
  if (/^(Checked|Completed|Closed|Reopened|Reviewed)/.test(line))
    return (
      <>
        <circle cx="8" cy="8" r="6.5" />
        <path d="M5.2 8.2 7.2 10.2 10.8 6.2" />
      </>
    )
  if (/^(Deleted|Removed|Cleared)/.test(line))
    return (
      <>
        <circle cx="8" cy="8" r="6.5" />
        <path d="M5 8h6" />
      </>
    )
  if (/^(Updated|Renamed|Changed|Set|Edited|Snoozed|Started)/.test(line)) return <path d="M11.5 2.5l2 2-8 8H3.5v-2zM9.5 4.5l2 2" />
  if (/^(Undid|Redid|Restored)/.test(line)) return <path d="M3 7h7a3 3 0 0 1 0 6H8M6 4 3 7l3 3" />
  return <circle cx="8" cy="8" r="2.2" fill="currentColor" stroke="none" />
}

/** Quoted names in a tool's sentence stand out; the rest stays muted. */
function emphasize(line: string): ReactNode[] {
  return line.split(/("[^"]+"|“[^”]+”)/).map((part, i) =>
    i % 2 ? <strong key={i}>{part.slice(1, -1)}</strong> : <span key={i}>{part}</span>,
  )
}

function Message({ m, undoable, onUndo }: { m: ChatMessage; undoable: boolean; onUndo: () => void }) {
  if (m.role === 'system') return <p className="assistant-msg system">{m.text}</p>
  if (m.role === 'tool') {
    const [first, ...rest] = m.text.split('\n')
    return (
      <div className={'assistant-receipt' + (m.tool?.error ? ' error' : '')} title={rest.length ? m.text : undefined}>
        <Icon d={receiptGlyph(first)} size={14} weight={1.7} />
        <span className="assistant-receipt-text">{emphasize(first)}</span>
        {undoable && (
          <button className="assistant-receipt-undo" onClick={onUndo}>
            Undo
          </button>
        )}
      </div>
    )
  }
  if (m.role === 'user') return <div className="assistant-msg user">{m.text}</div>
  return <p className="assistant-msg model">{m.text}</p>
}

/**
 * Voice and chat: the "Ask or say…" launcher in the corner, and the panel it opens beside the
 * week. A live session hears, speaks and types, and acts on the planner through the same tools
 * the page offers agents. Typing works on its own; the microphone is a switch on top of it.
 */
export function Assistant() {
  const open = useStore((s) => s.assistantOpen)
  const setOpen = useStore((s) => s.setAssistantOpen)
  const view = useStore((s) => s.view)
  const setView = useStore((s) => s.setView)
  const voiceProvider = useStore((s) => voiceModel(s.data.settings)?.provider)
  const voiceKey = useStore((s) => voiceModel(s.data.settings)?.key)
  const historyHas = useStore((s) => s.historyHas)
  const historySince = useStore((s) => s.historySince)
  const undo = useStore((s) => s.undo)
  // Any change to the document re-renders, so a receipt's Undo goes away once something else changed.
  useStore((s) => s.data)

  const [settingsOpen, setSettingsOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  // Conversations survive a reload on this device; a new session is told how the open one went.
  const [chatStore, setChatStore] = useState<ChatStore>(() => loadChats())
  useEffect(() => saveChats(chatStore), [chatStore])
  const currentChat = chatStore.chats.find((c) => c.id === chatStore.current)
  const messages = currentChat?.messages ?? []
  const [renaming, setRenaming] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [status, setStatus] = useState<LiveStatus>('idle')
  const [micOn, setMicOn] = useState(false)
  const [muted, setMuted] = useState(false)
  const [modelDraft, setModelDraft] = useState('')
  const [userDraft, setUserDraft] = useState('')
  /** Asked, and nothing back yet. */
  const [pending, setPending] = useState(false)

  const clientRef = useRef<LiveClient | null>(null)
  const messagesRef = useRef(messages)
  messagesRef.current = messages
  // The same session, as rendering sees it: the ref is for the handlers, which need it at once.
  const [session, setSession] = useState<LiveClient | null>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  useDismiss(menuRef, menuOpen, () => setMenuOpen(false))

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages, modelDraft, userDraft])

  // Closing the panel stops the microphone; the session itself stays up for when it opens again.
  useEffect(() => {
    if (open) inputRef.current?.focus()
    else clientRef.current?.stopMic()
  }, [open])

  // A new key means a new session; unmounting ends the current one.
  useEffect(
    () => () => {
      clientRef.current?.disconnect()
      clientRef.current = null
      setSession(null)
    },
    [voiceKey, voiceProvider],
  )

  /** The session, made on first use; without a key the setup opens instead. */
  const client = (): LiveClient | null => {
    if (!voiceKey) {
      setSettingsOpen(true)
      return null
    }
    if (clientRef.current) return clientRef.current
    const chatId = chatStore.current
    const callbacks: LiveCallbacks = {
      onStatus: (s) => {
        setStatus(s)
        if (s === 'idle' || s === 'error') setPending(false)
      },
      onMessage: (m) => {
        // Into the chat this session belongs to, even if another was opened meanwhile.
        setChatStore((st) => ({ ...st, chats: st.chats.map((c) => (c.id === chatId ? { ...c, messages: [...c.messages, m], updated: Date.now() } : c)) }))
        if (m.role === 'model' || m.role === 'system') setPending(false)
      },
      onModelDraft: (t) => {
        setModelDraft(t)
        if (t) setPending(false)
      },
      onUserDraft: setUserDraft,
      onMicChange: setMicOn,
    }
    // Typing goes to a cheap text model; the mic opens a voice session.
    const history = () => messagesRef.current
    const c = voiceProvider === 'openai' ? new OpenAITextClient(voiceKey, callbacks, history) : new GeminiTextClient(voiceKey, callbacks, history)
    clientRef.current = c
    setSession(c)
    return c
  }

  const ask = (text: string) => {
    const c = client()
    if (!c) return
    c.sendText(text)
    setPending(true)
  }

  const send = () => {
    const t = draft.trim()
    if (!t) return
    ask(t)
    setDraft('')
  }

  const waitingAsk = useRef<string | null>(null)
  useEffect(() => {
    if (!voiceKey || !waitingAsk.current) return
    const text = waitingAsk.current
    waitingAsk.current = null
    ask(text)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when a key arrives
  }, [voiceKey, voiceProvider])

  // Other screens ask on the person's behalf (a fresh goal's "Suggest steps").
  useEffect(() => {
    const onAsk = (e: Event) => {
      const text = (e as CustomEvent<string>).detail
      if (!text) return
      setOpen(true)
      // No key yet: the setup opens, and the question goes out once a key is saved.
      if (!voiceKey) waitingAsk.current = text
      ask(text)
    }
    window.addEventListener(ASK_EVENT, onAsk)
    return () => window.removeEventListener(ASK_EVENT, onAsk)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reopen with the current session key
  }, [voiceKey, voiceProvider])

  const toggleMic = () => {
    const c = client()
    if (!c) return
    if (micOn) c.stopMic()
    else void c.startMic()
  }

  const toggleMute = () => {
    const next = !muted
    setMuted(next)
    clientRef.current?.setMuted(next)
  }

  const endSession = () => {
    clientRef.current?.disconnect()
    clientRef.current = null
    setSession(null)
    setModelDraft('')
    setUserDraft('')
    setPending(false)
  }

  /** Open another conversation: the session ends, and the next message starts one that knows this chat. */
  const openChat = (id: string, next?: ChatStore) => {
    endSession()
    const st = next ?? chatStore
    messagesRef.current = st.chats.find((c) => c.id === id)?.messages ?? []
    setChatStore({ ...st, current: id })
  }

  const startChat = () => {
    if (!messages.length) return
    const c = newChat()
    openChat(c.id, { ...chatStore, chats: [c, ...chatStore.chats] })
  }

  const deleteChat = (id: string) => {
    const rest = chatStore.chats.filter((c) => c.id !== id)
    if (id !== chatStore.current) return setChatStore({ ...chatStore, chats: rest })
    const next = rest.filter((c) => c.messages.length).sort((a, b) => b.updated - a.updated)[0] ?? newChat()
    openChat(next.id, { current: next.id, chats: rest.includes(next) ? rest : [next, ...rest] })
  }

  const renameChat = (id: string, title: string) => {
    setChatStore((st) => ({ ...st, chats: st.chats.map((c) => (c.id === id ? { ...c, title: title.trim() || undefined } : c)) }))
    setRenaming(null)
  }

  const pick = (fn: () => void) => () => {
    setMenuOpen(false)
    fn()
  }

  const live = status === 'connecting' || status === 'ready'
  const mode: OrbMode = status === 'connecting' || pending ? 'thinking' : modelDraft ? 'speaking' : micOn ? 'listening' : 'idle'
  const statusLabel = !voiceKey
    ? 'Not set up'
    : status === 'error'
      ? 'Connection problem'
      : status === 'connecting'
        ? 'Connecting…'
        : mode === 'thinking'
          ? 'Thinking'
          : mode === 'speaking'
            ? muted
              ? 'Replying'
              : 'Speaking'
            : mode === 'listening'
              ? 'Listening'
              : status === 'ready'
                ? 'Connected'
                : 'Ready'
  const empty = messages.length === 0 && !modelDraft && !userDraft
  // What the orb moves to: the person while listening, the model while it speaks aloud; otherwise its own motion.
  const voice = mode === 'listening' ? (session?.micAnalyser ?? null) : mode === 'speaking' && !muted ? (session?.voiceAnalyser ?? null) : null

  if (!open) {
    return (
      <>
        <button className="assistant-launcher" title="Ask or say something (⌘J)" onClick={() => setOpen(true)}>
          <Orb size={26} still />
          <span>Ask or say…</span>
          <kbd className="key" aria-hidden="true">
            ⌘J
          </kbd>
        </button>
        {settingsOpen && <AssistantSettings onClose={() => setSettingsOpen(false)} />}
      </>
    )
  }

  return (
    <>
      <aside
        className="assistant-panel"
        aria-label="Voice and chat"
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          if (menuOpen) setMenuOpen(false)
          else setOpen(false)
        }}
      >
        <header className="assistant-head">
          <Orb size={22} mode={mode} voice={voice} />
          <span className={'assistant-status' + (status === 'error' ? ' error' : '')} role="status">
            {statusLabel}
          </span>
          <span className="assistant-spacer" />
          {live && (
            <button className="ghost-btn subtle" aria-pressed={muted} title={muted ? 'Let it speak' : 'Keep it quiet; replies still show as text'} onClick={toggleMute}>
              {muted ? 'Unmute' : 'Mute'}
            </button>
          )}
          {live && (
            <button className="ghost-btn subtle" title="Close the session" onClick={endSession}>
              End
            </button>
          )}
          <div className="more-wrap" ref={menuRef}>
            <button
              className={'more-btn' + (menuOpen ? ' open' : '')}
              aria-label="Voice and chat options"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
            >
              <Icon d={MORE} />
            </button>
            {menuOpen && (
              <div className="head-menu" role="menu">
                <button role="menuitem" disabled={!messages.length} onClick={() => pick(startChat)()}>
                  New chat
                </button>
                {chatStore.chats.some((c) => c.messages.length) && (
                  <div className="chat-list" role="group" aria-label="Chats">
                    {chatStore.chats
                      .filter((c) => c.messages.length)
                      .sort((a, b) => b.updated - a.updated)
                      .map((c) =>
                        renaming === c.id ? (
                          <form key={c.id} className="chat-row" onSubmit={(e) => (e.preventDefault(), renameChat(c.id, new FormData(e.currentTarget).get('t') as string))}>
                            <input name="t" autoFocus defaultValue={chatTitle(c)} aria-label="Chat name" onBlur={(e) => renameChat(c.id, e.target.value)} onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), setRenaming(null))} />
                          </form>
                        ) : (
                          <div key={c.id} className={'chat-row' + (c.id === chatStore.current ? ' on' : '')}>
                            <button role="menuitemradio" aria-checked={c.id === chatStore.current} className="chat-open" onClick={() => pick(() => c.id !== chatStore.current && openChat(c.id))()}>
                              <span className="chat-name">{chatTitle(c)}</span>
                              <span className="chat-when">{chatWhen(c.updated)}</span>
                            </button>
                            <button className="chat-act" aria-label={`Rename ${chatTitle(c)}`} title="Rename" onClick={() => setRenaming(c.id)}>
                              ✎
                            </button>
                            <button className="chat-act" aria-label={`Delete ${chatTitle(c)}`} title="Delete" onClick={() => deleteChat(c.id)}>
                              ×
                            </button>
                          </div>
                        ),
                      )}
                  </div>
                )}
                <div className="menu-sep" role="separator" />
                <button role="menuitem" onClick={pick(() => setSettingsOpen(true))}>
                  {voiceKey ? 'Voice model…' : 'Set up a voice model…'}
                </button>
              </div>
            )}
          </div>
          <button className="more-btn" aria-label="Close" onClick={() => setOpen(false)}>
            <Icon d={CLOSE} size={14} weight={1.6} />
          </button>
        </header>

        <div className={'assistant-body' + (empty ? ' empty' : '')}>
          {empty ? (
            <>
              <div className="assistant-hero">
                <Orb size={168} mode={mode} voice={voice} halo />
                <h2>Say it or type it.</h2>
                <p>It works the page the way you would.</p>
              </div>
              <div className="assistant-try">
                <span className="assistant-try-label">Try</span>
                {TRY.map((t) => (
                  <button key={t} className="assistant-try-row" onClick={() => ask(t)}>
                    <span>{t}</span>
                    <Icon d={RETURN} size={14} />
                  </button>
                ))}
                <p className="assistant-try-hint">
                  See Settings ›{' '}
                  <button className="assistant-try-link" onClick={() => setView({ name: 'guide', from: view.name === 'guide' ? view.from : view })}>
                    How this works
                  </button>{' '}
                  for more suggestions.
                </p>
              </div>
            </>
          ) : (
            <div className="assistant-log">
              {messages.map((m) => (
                <Message key={m.id} m={m} undoable={!!m.tool?.changed && historyHas(m.tool.history) && historySince(m.tool.history) === 0} onUndo={() => undo()} />
              ))}
              {userDraft && (
                <div className="assistant-msg user live">
                  {userDraft}
                  <span className="assistant-caret" />
                </div>
              )}
              {modelDraft && <p className="assistant-msg model live">{modelDraft}</p>}
              <div ref={endRef} />
            </div>
          )}
        </div>

        <footer className="assistant-dock">
          {voiceKey ? (
            <div className="assistant-input-row">
              <input
                ref={inputRef}
                className="assistant-input"
                type="text"
                value={draft}
                placeholder="Ask or say…"
                aria-label="Ask or say something"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (isEnter(e)) send()
                }}
              />
              <button
                className={'assistant-mic' + (micOn ? ' on' : '')}
                aria-pressed={micOn}
                aria-label={micOn ? 'Stop listening' : 'Talk'}
                title={micOn ? 'Stop listening' : 'Talk'}
                onClick={toggleMic}
              >
                {micOn ? <Orb size={30} mode={mode} voice={voice} /> : <Icon d={MIC} size={18} weight={1.6} />}
              </button>
            </div>
          ) : (
            <>
              <button className="primary-btn assistant-connect" onClick={() => setSettingsOpen(true)}>
                Connect a voice model
              </button>
              <p className="assistant-connect-hint">
                Needs an OpenAI or Gemini API key.
              </p>
            </>
          )}
        </footer>
      </aside>
      {settingsOpen && <AssistantSettings onClose={() => setSettingsOpen(false)} />}
    </>
  )
}
