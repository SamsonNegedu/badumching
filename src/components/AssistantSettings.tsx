import { useState } from 'react'
import { useStore } from '../store'
import { voiceModel, type VoiceProvider } from '../voice'
import { Modal } from './Modal'

const PROVIDERS: Record<VoiceProvider, { label: string; field: string; placeholder: string; url: string; site: string }> = {
  openai: { label: 'OpenAI', field: 'OpenAI API key', placeholder: 'sk-...', url: 'https://platform.openai.com/api-keys', site: 'the OpenAI dashboard' },
  gemini: { label: 'Gemini', field: 'Gemini API key', placeholder: 'AIzaSy...', url: 'https://aistudio.google.com/apikey', site: 'Google AI Studio' },
}

/** Voice & chat setup: pick the model and paste its key; keys stay on this device. */
export function AssistantSettings({ onClose }: { onClose: () => void }) {
  const settings = useStore((s) => s.data.settings)
  const setGeminiKey = useStore((s) => s.setGeminiKey)
  const setVoice = useStore((s) => s.setVoice)
  const [provider, setProvider] = useState<VoiceProvider>(() => voiceModel(settings)?.provider ?? 'openai')
  const saved = provider === 'openai' ? settings.openaiKey : settings.geminiKey
  const [keys, setKeys] = useState<Record<VoiceProvider, string>>({ openai: settings.openaiKey ?? '', gemini: settings.geminiKey ?? '' })
  const p = PROVIDERS[provider]
  const setKey = (k?: string) => (provider === 'openai' ? setVoice({ openaiKey: k }) : setGeminiKey(k))

  return (
    <Modal label="Voice and chat settings" onClose={onClose}>
      <div className="modal">
        <h2>Voice &amp; chat</h2>
        <p className="modal-sub">Talk or type to your planner. It hears, speaks and acts through the same tools the page offers agents.</p>

        <div className="field">
          <label>Model</label>
          <div className="theme-seg" role="group" aria-label="Voice model">
            {(Object.keys(PROVIDERS) as VoiceProvider[]).map((id) => (
              <button key={id} className={provider === id ? 'active' : ''} onClick={() => setProvider(id)}>
                {PROVIDERS[id].label}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label htmlFor="voice-key">{p.field}</label>
          <input
            id="voice-key"
            className="text-field"
            type="password"
            value={keys[provider]}
            placeholder={p.placeholder}
            autoFocus
            onChange={(e) => setKeys({ ...keys, [provider]: e.target.value })}
          />
          <p className="field-help">
            Get a key from{' '}
            <a href={p.url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent)', textDecoration: 'underline' }}>
              {p.site}
            </a>
            . It is stored in this browser only and never uploaded to the cloud database. Use costs go to your own account.
          </p>
        </div>

        <div className="modal-actions">
          {saved && (
            <button
              className="ghost-btn danger"
              onClick={() => {
                setKey(undefined)
                onClose()
              }}
            >
              Disconnect
            </button>
          )}
          <button className="ghost-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="primary-btn"
            disabled={!keys[provider].trim()}
            onClick={() => {
              setKey(keys[provider].trim())
              setVoice({ voiceProvider: provider })
              onClose()
            }}
          >
            Save and use {p.label}
          </button>
        </div>
      </div>
    </Modal>
  )
}
