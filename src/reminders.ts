import type { AppData } from './types'
import { activeGoal } from './board'
import { checkinDue, checkinOn, clockOf, dayKeyOf } from './daily'
import { goalTimeOn, inWorkHours } from './schedule'
import { plainText } from './text'
import { toISODate } from './week'

/**
 * Reminders while the app is open (a tab or installed to the home screen): today's timed to-dos and
 * meetings at their time, any hour; the goal time and the check-in once a day, never in work hours.
 * Reminders with the app closed need push from a server (ticket #10).
 */

export interface Reminder {
  /** Unique per day, so each shows once. */
  key: string
  title: string
  body: string
}

export function dueReminders(data: AppData, now: Date): Reminder[] {
  if (!data.settings.reminders) return []
  const date = toISODate(now)
  const day = dayKeyOf(now)
  const time = clockOf(now)
  const out: Reminder[] = []
  // Timed items fire within 15 minutes of their time, so a late open doesn't replay the morning.
  if (date >= data.week.start) {
    for (const b of data.week.days[day] ?? []) {
      if (b.type !== 'todo' || b.done || !b.at || time < b.at || time >= addMinutes(b.at, 15)) continue
      out.push({ key: `item:${date}:${b.id}:${b.at}`, title: plainText(b.text) || 'Planned item', body: `Planned for ${b.at}` })
    }
  }
  if (inWorkHours(data.settings, day, time)) return out
  const at = goalTimeOn(data.settings, day)
  const goal = activeGoal(data, date)
  // Within the hour after goal time, so opening the app late in the evening doesn't nag about it.
  if (at && goal && time >= at && time < addMinutes(at, 60) && date >= data.week.start) {
    const step = (data.week.days[day] ?? []).find((b) => b.type === 'todo' && !b.done && b.goalId === goal.id)
    out.push({ key: `goal:${date}`, title: `Time for ${goal.name}`, body: step ? `Next: ${plainText(step.text)}${step.min ? ` (or just ${step.min})` : ''}` : 'Pick one small step.' })
  }
  if (checkinDue(data.settings, day, time) && !checkinOn(data, date)) {
    out.push({ key: `checkin:${date}`, title: 'How did today go?', body: 'Great, OK or rough: one tap on Today.' })
  }
  return out
}

function addMinutes(hhmm: string, add: number): string {
  const [h, m] = hhmm.split(':').map(Number)
  const t = Math.min(h * 60 + m + add, 24 * 60)
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
}
