import type { AppData, Block, Checkin, DayKey, Settings } from './types'
import { DAY_KEYS } from './types'
import { goalTimeOn, inWorkHours } from './schedule'
import { goalById } from './goals'
import { plainText } from './text'
import { dayDate, parseISODate, toISODate } from './week'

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

/** The check-in for a date: the dated record, else an older one kept on that date's week column. */
export function checkinOn(data: AppData, date: string): Checkin | undefined {
  const dated = data.checkins?.[date]
  if (dated) return dated
  const d = parseISODate(date)
  for (const w of [data.week, ...data.archive]) {
    const end = toISODate(dayDate(w.start, 6))
    if (date >= w.start && date <= end) return w.checkins?.[dayKeyOf(d)]
  }
  return undefined
}

/** The ISO date a week column stands for: today when today is in it, else its first day. */
export function dateOfDay(weekStartIso: string, day: Exclude<DayKey, 'notes'>, now = new Date()): string {
  const today = toISODate(now)
  const offset = day === 'weekend' ? 5 : ['mon', 'tue', 'wed', 'thu', 'fri'].indexOf(day)
  const first = toISODate(dayDate(weekStartIso, offset))
  if (day === 'weekend' && today >= first && today <= toISODate(dayDate(weekStartIso, 6))) return today
  return first
}

/** What was planned on a date's week column, in whichever week (current or archived) holds it. */
function plannedOn(data: AppData, date: string): number {
  for (const w of [data.week, ...data.archive]) {
    if (date >= w.start && date <= toISODate(dayDate(w.start, 6))) return w.days[dayKeyOf(parseISODate(date))]?.length ?? 0
  }
  return 0
}

/** Yesterday, when it had a plan and no check-in, and today has none yet; answering today drops it. */
export function missedCheckin(data: AppData, today: string): string | undefined {
  const y = parseISODate(today)
  y.setDate(y.getDate() - 1)
  const prev = toISODate(y)
  if (checkinOn(data, today) || checkinOn(data, prev)) return undefined
  return plannedOn(data, prev) ? prev : undefined
}

/** Consecutive days with a check-in (a skip counts), ending today or, before today's, yesterday. */
export function checkinStreak(data: AppData, today: string): number {
  const d = parseISODate(today)
  if (!checkinOn(data, today)) d.setDate(d.getDate() - 1)
  let n = 0
  while (checkinOn(data, toISODate(d))) {
    n++
    d.setDate(d.getDate() - 1)
  }
  return n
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

/** Open to-dos left on the day before today on this week; meetings and repeating ones stay put. */
export function leftFromYesterday(data: AppData, now = new Date()): { day: Exclude<DayKey, 'notes'>; ids: string[] } | undefined {
  const today = toISODate(now)
  if (today < data.week.start) return undefined
  const order: Exclude<DayKey, 'notes'>[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'weekend']
  const i = order.indexOf(dayKeyOf(now))
  if (i <= 0) return undefined
  const day = order[i - 1]
  const ids = (data.week.days[day] ?? []).filter((b) => b.type === 'todo' && !b.done && !b.eventId && !b.routineId).map((b) => b.id)
  return ids.length ? { day, ids } : undefined
}
