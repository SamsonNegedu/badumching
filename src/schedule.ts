import type { DayKey, Settings } from './types'

/**
 * When goal work happens. Goal time is set per day (weekdays one by one, the
 * weekend as one); an empty string means no goal time that day. Unset days fall back to defaults.
 */

export type PlanDay = Exclude<DayKey, 'notes'>

export const DEFAULT_GOAL_TIME: Record<'weekday' | 'weekend', string> = { weekday: '18:30', weekend: '10:00' }

/** The goal time on a day as HH:MM, or undefined when that day has none. */
export function goalTimeOn(settings: Settings, day: PlanDay): string | undefined {
  const set = settings.goalTimes?.[day]
  if (set === '') return undefined
  return set ?? (day === 'weekend' ? DEFAULT_GOAL_TIME.weekend : DEFAULT_GOAL_TIME.weekday)
}
