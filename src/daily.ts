import type { AppData, Block, DayKey, Settings } from './types'
import { DAY_KEYS } from './types'
import { goalTimeOn, inWorkHours } from './schedule'
import { goalById } from './goals'
import { plainText } from './text'
import { parseISODate } from './week'

/**
 * Daily use: which day today is on the week, when the end-of-day check-in is due, the one missed
 * check-in worth offering, a goal's habits and recent notes, and what today did for a goal.
 */

/** The week column a date falls in. */
export function dayKeyOf(date: Date): Exclude<DayKey, 'notes'> {
  const dow = date.getDay()
  return dow === 0 || dow === 6 ? 'weekend' : (DAY_KEYS[dow - 1] as Exclude<DayKey, 'notes'>)
}

/** HH:MM of a date. */
export const clockOf = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

/**
 * The check-in shows after the day's goal time, or after work ends on a day with none; never
 * inside work hours, and on a day with neither, from 18:00.
 */
export function checkinDue(settings: Settings, day: Exclude<DayKey, 'notes'>, now: string): boolean {
  if (inWorkHours(settings, day, now)) return false
  const from = goalTimeOn(settings, day) ?? (day !== 'weekend' ? settings.workHours?.end : undefined) ?? '18:00'
  return now >= from
}

const ORDER: Exclude<DayKey, 'notes'>[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'weekend']

/** Yesterday on this week, when it had a plan, no check-in, and today has none yet; answering today drops it. */
export function missedCheckin(data: AppData, today: Exclude<DayKey, 'notes'>): Exclude<DayKey, 'notes'> | undefined {
  const i = ORDER.indexOf(today)
  if (i <= 0) return undefined
  const prev = ORDER[i - 1]
  if (data.week.checkins?.[today] || data.week.checkins?.[prev]) return undefined
  return data.week.days[prev]?.length ? prev : undefined
}

function walk(blocks: Block[] | undefined, fn: (b: Block) => void) {
  for (const b of blocks ?? []) {
    fn(b)
    walk(b.children, fn)
  }
}

/** A goal's routines with how many of this week's instances are done. */
export function goalHabits(data: AppData, goalId: string): { id: string; name: string; done: number; total: number }[] {
  return data.routines
    .filter((r) => r.goalId === goalId)
    .map((r) => {
      let done = 0
      let total = 0
      for (const d of DAY_KEYS) {
        walk(data.week.days[d], (b) => {
          if (b.routineId === r.id) {
            total++
            if (b.done) done++
          }
        })
      }
      return { id: r.id, name: plainText(r.text), done, total }
    })
}

/** The latest journal lines linked to a goal, newest first. */
export function goalNotes(data: AppData, goalId: string, limit = 3): { date: string; text: string }[] {
  const out: { date: string; text: string }[] = []
  for (const l of data.lists) {
    for (const e of l.entries ?? []) {
      walk(e.blocks, (b) => {
        if (b.goalId === goalId && plainText(b.text).trim()) out.push({ date: e.date, text: plainText(b.text) })
      })
    }
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, limit)
}

/** Share of a goal's estimated work (done and open) that was ticked off on `day` this week. */
export function dayShare(data: AppData, goalId: string, day: DayKey): number {
  if (!goalById(data, goalId)) return 0
  let all = 0
  let today = 0
  const seen = new Set<string>()
  const count = (b: Block, onDay: boolean) => {
    if (b.type !== 'todo' || b.goalId !== goalId || seen.has(b.id)) return
    seen.add(b.id)
    const m = b.minutes ?? 30
    all += m
    if (onDay && b.done) today += m
  }
  for (const d of DAY_KEYS) walk(data.week.days[d], (b) => count(b, d === day))
  for (const l of data.lists) walk(l.items, (b) => count(b, false))
  return all ? Math.round((today / all) * 100) : 0
}

/** Whole days since a date, for "2 days ago" labels. */
export const daysAgo = (today: string, date: string) =>
  Math.round((parseISODate(today).getTime() - parseISODate(date).getTime()) / 86_400_000)
