import type { AppData } from './types'

/**
 * All persistence goes through this interface so a sync backend
 * (Supabase, a small API, etc.) can replace localStorage later
 * without touching the store or UI.
 */
export interface StorageAdapter {
  load(): Promise<AppData | null>
  save(data: AppData): Promise<void>
}

const KEY = 'badumching:data'

/** Size of the last save, in characters; browsers allow about 5 million per site. */
let savedChars = 0
export const savedSize = () => savedChars
/** Past this, warn that photos are filling the browser's room (about 80% of the usual limit). */
export const NEAR_FULL = 4_000_000

export const localStorageAdapter: StorageAdapter = {
  async load() {
    try {
      const raw = localStorage.getItem(KEY)
      return raw ? (JSON.parse(raw) as AppData) : null
    } catch {
      return null
    }
  },
  async save(data) {
    const raw = JSON.stringify(data)
    localStorage.setItem(KEY, raw)
    savedChars = raw.length
  },
}

export const storage: StorageAdapter = localStorageAdapter
