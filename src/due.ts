import { toISODate } from './week'

/**
 * A to-do's fixed date, with a time when it has one: "2027-01-12" or "2027-01-12T09:30", local.
 * The forms sort and compare as plain strings.
 */

const DUE = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{1,2}):(\d{2}))?$/

/** Read a date with an optional time; undefined when it is not one. "9:05" becomes "09:05". */
export function parseDue(raw: string): string | undefined {
  const m = DUE.exec(raw.trim())
  if (!m) return undefined
  const [, day, h, min] = m
  const d = new Date(`${day}T12:00:00`)
  if (Number.isNaN(d.getTime()) || toISODate(d) !== day) return undefined
  if (h === undefined) return day
  if (Number(h) > 23 || Number(min) > 59) return undefined
  return `${day}T${h.padStart(2, '0')}:${min}`
}

export const dueDay = (due: string) => due.slice(0, 10)
export const dueTime = (due: string) => (due.length > 10 ? due.slice(11, 16) : '')

/** Passed: a dated one once its day is over, a timed one once its time is. */
export function isOverdue(due: string, now = new Date()): boolean {
  const today = toISODate(now)
  if (!dueTime(due)) return due < today
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  return due < `${today}T${clock}`
}

/** "12 Jan" or "12 Jan, 09:30". */
export function formatDue(due: string): string {
  const day = new Date(`${dueDay(due)}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
  const t = dueTime(due)
  return t ? `${day}, ${t}` : day
}

/** The same with a day and time changed; an empty day clears it, an empty time keeps the day only. */
export function withDue(day: string, time: string): string | undefined {
  if (!day) return undefined
  return time ? `${day}T${time}` : day
}

interface Placed {
  block: import('./types').Block
  listId: string
  parentId?: string
}

/** Open to-dos on pages (not yet on a day) due on the given day, earliest time first. */
export function dueOnPages(lists: { id: string; items?: import('./types').Block[] }[], day: string): Placed[] {
  const out: Placed[] = []
  const walk = (blocks: import('./types').Block[], listId: string, parentId?: string) => {
    for (const b of blocks) {
      if (b.type === 'todo' && !b.done && b.due && dueDay(b.due) === day) out.push({ block: b, listId, parentId })
      if (b.children?.length) walk(b.children, listId, b.id)
    }
  }
  for (const l of lists) walk(l.items ?? [], l.id)
  return out.sort((a, b) => (dueTime(a.block.due!) || '99').localeCompare(dueTime(b.block.due!) || '99'))
}
