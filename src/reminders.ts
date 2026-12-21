import type { AppData } from './types'
import { activeGoal } from './board'
import { checkinDue, checkinOn, clockOf, dayKeyOf } from './daily'
import { goalTimeOn, inWorkHours } from './schedule'
import { plainText } from './text'
import { toISODate } from './week'

/**
 * Reminders while the app is open (a tab or installed to the home screen): one at the day's goal
 * time and one when the check-in is due, each at most once a day and never inside work hours.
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
  if (inWorkHours(data.settings, day, time)) return []
  const out: Reminder[] = []
  const at = goalTimeOn(data.settings, day)
  const goal = activeGoal(data, date)
  // Within the hour after goal time, so opening the app late in the evening doesn't nag about it.
  if (at && goal && time >= at && time < addHour(at) && date >= data.week.start) {
    const step = (data.week.days[day] ?? []).find((b) => b.type === 'todo' && !b.done && b.goalId === goal.id)
    out.push({ key: `goal:${date}`, title: `Time for ${goal.name}`, body: step ? `Next: ${plainText(step.text)}${step.min ? ` (or just ${step.min})` : ''}` : 'Pick one small step.' })
  }
  if (checkinDue(data.settings, day, time) && !checkinOn(data, date)) {
    out.push({ key: `checkin:${date}`, title: 'How did today go?', body: 'Great, OK or rough: one tap on Today.' })
  }
  return out
}

function addHour(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number)
  return h >= 23 ? '24:00' : `${String(h + 1).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}
