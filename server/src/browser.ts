// The little of a browser the web app's code reaches for. Import this before anything from ../../src.
import { parseHTML } from 'linkedom'

const memory = new Map<string, string>()
const { document } = parseHTML('<!doctype html><html><body></body></html>')

Object.assign(globalThis, {
  document,
  localStorage: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => void memory.set(key, value),
    removeItem: (key: string) => void memory.delete(key),
  },
})
