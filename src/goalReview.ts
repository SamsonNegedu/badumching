import type { AppData, Block, Mood, Week } from './types'
import { DAY_KEYS } from './types'
import { goals } from './goals'
import { goalForecast } from './board'
import { plainText } from './text'

/** Goal by goal for one archived week: steps done and missed, and a budget to suggest for next week. */
export interface GoalWeek {
  id: string
  name: string
  done: number
  missed: number
  minutes: number
  suggest?: number
}

function walk(blocks: Block[] | undefined, fn: (b: Block) => void) {
  for (const b of blocks ?? []) {
    fn(b)
    walk(b.children, fn)
  }
}

/**
 * The suggested budget is what the target needs per week when there is one, otherwise what the
 * week actually took (rounded to 30 minutes); no suggestion for a goal with neither.
 */
export function goalWeeks(data: AppData, week: Week, today: string): GoalWeek[] {
  return goals(data).map((g) => {
    let done = 0
    let missed = 0
    let minutes = 0
    for (const d of DAY_KEYS) {
      walk(week.days[d], (b) => {
        if (b.type !== 'todo' || b.goalId !== g.id) return
        if (b.done) {
          done++
          minutes += b.minutes ?? 0
        } else if (d !== 'notes') missed++
      })
    }
    const f = goalForecast(data, g.id, today)
    const need = f?.neededPerWeek
    const raw = need ?? (minutes || undefined)
    return { id: g.id, name: g.label, done, missed, minutes, suggest: raw ? Math.max(30, Math.ceil(raw / 30) * 30) : undefined }
  })
}

const MOOD_WORD: Record<Mood, string> = { great: 'great', ok: 'ok', rough: 'rough' }

/** "2 great, 2 ok, 1 rough", or undefined when no day was checked in. */
export function moodSummary(week: Week, data?: AppData): string | undefined {
  const n: Record<Mood, number> = { great: 0, ok: 0, rough: 0 }
  const days = new Map(Object.entries(week.checkins ?? {}).map(([k, c]) => [k, c]))
  const end = new Date(`${week.start}T12:00:00`)
  end.setDate(end.getDate() + 6)
  const last = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`
  for (const [date, c] of Object.entries(data?.checkins ?? {})) if (date >= week.start && date <= last) days.set(date, c)
  for (const c of days.values()) if (c?.mood) n[c.mood]++
  const parts = (Object.keys(n) as Mood[]).filter((m) => n[m]).map((m) => `${n[m]} ${MOOD_WORD[m]}`)
  return parts.length ? parts.join(', ') : undefined
}

/** Journal lines written during a week (Monday to Sunday), oldest first. */
export function weekNotes(data: AppData, week: Week, limit = 6): { date: string; text: string }[] {
  const start = week.start
  const end = new Date(`${start}T12:00:00`)
  end.setDate(end.getDate() + 6)
  const last = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`
  const out: { date: string; text: string }[] = []
  for (const l of data.lists) {
    for (const e of l.entries ?? []) {
      if (e.date < start || e.date > last) continue
      walk(e.blocks, (b) => {
        const t = plainText(b.text).trim()
        if (t) out.push({ date: e.date, text: t })
      })
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1)).slice(0, limit)
}
