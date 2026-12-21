import { describe, expect, it } from 'vitest'
import type { Settings } from './types'
import { voiceModel } from './voice'

const s = (over: Partial<Settings>) => ({ accent: 'iris', theme: 'system', ...over }) as Settings

describe('voice model', () => {
  it('uses the chosen model when its key is set, else whichever has a key', () => {
    expect(voiceModel(s({}))).toBeUndefined()
    expect(voiceModel(s({ geminiKey: 'g' }))).toEqual({ provider: 'gemini', key: 'g' })
    expect(voiceModel(s({ openaiKey: 'o' }))).toEqual({ provider: 'openai', key: 'o' })
    expect(voiceModel(s({ geminiKey: 'g', openaiKey: 'o' }))).toEqual({ provider: 'gemini', key: 'g' })
    expect(voiceModel(s({ geminiKey: 'g', openaiKey: 'o', voiceProvider: 'openai' }))).toEqual({ provider: 'openai', key: 'o' })
    expect(voiceModel(s({ geminiKey: 'g', voiceProvider: 'openai' }))).toEqual({ provider: 'gemini', key: 'g' })
  })
})
