import { beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetConsent, pendingConsent, rememberConsent } from './consent'

beforeEach(() => {
  const mem = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  })
})

describe('pending consent', () => {
  it('lasts ten minutes and can be forgotten', () => {
    rememberConsent('abc', 0)
    expect(pendingConsent(60_000)).toBe('abc')
    expect(pendingConsent(11 * 60_000)).toBeNull()
    forgetConsent()
    expect(pendingConsent(60_000)).toBeNull()
  })
})
