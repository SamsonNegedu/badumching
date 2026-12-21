import type { Settings } from './types'

export type VoiceProvider = 'gemini' | 'openai'

export const VOICE_NAMES: Record<VoiceProvider, string> = { gemini: 'Gemini', openai: 'OpenAI' }

/** The model behind voice and chat: the chosen one when its key is set, else whichever has a key. */
export function voiceModel(s: Settings): { provider: VoiceProvider; key: string } | undefined {
  const keys: Record<VoiceProvider, string | undefined> = { gemini: s.geminiKey, openai: s.openaiKey }
  const order: VoiceProvider[] = s.voiceProvider === 'openai' ? ['openai', 'gemini'] : ['gemini', 'openai']
  const provider = order.find((p) => keys[p])
  return provider ? { provider, key: keys[provider]! } : undefined
}
