import { useEffect, useState } from 'react'
import { useStore } from '../store'
import { goalById } from '../goals'
import { rankedGoals } from '../roadmap'
import { plainText } from '../text'
import { activeGoal } from '../board'
import { checkinDue, checkinOn, checkinStreak, clockOf, leftFromYesterday, dayKeyOf, dayShare, daysAgo, missedCheckin } from '../daily'
import { journalLine } from '../journal'
import { DEFAULT_DAY_HOURS } from '../capacity'
import { parseISODate, toISODate } from '../week'
import type { DayKey, Mood } from '../types'
import { TodoSection } from './TodoSection'
import { GoalStrip } from './WeekView'
import { dueOnPages, dueTime } from '../due'

const DAY_NAME: Record<Exclude<DayKey, 'notes'>, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', weekend: 'the weekend' }
const MOODS: [Mood, string][] = [
  ['great', 'Great'],
  ['ok', 'OK'],
  ['rough', 'Rough'],
]

/** Today on one screen: the nearest goal, today's list, and the evening check-in. */
export function TodayView() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(t)
  }, [])
  const data = useStore((s) => s.data)
  const day = dayKeyOf(now)
  const live = toISODate(now) >= data.week.start
  const hours = day === 'weekend' ? (data.settings.weekendHours ?? data.settings.dayHours ?? DEFAULT_DAY_HOURS) : (data.settings.dayHours ?? DEFAULT_DAY_HOURS)
  const todayIso = toISODate(now)
  const missed = missedCheckin(data, todayIso)
  // Each goal with a step today, with why it matters and what it earns: the reason, where the work is.
  const rank = rankedGoals(data).map((g) => g.id)
  const byRank = (a: string, b: string) => (rank.indexOf(a) + 1 || Infinity) - (rank.indexOf(b) + 1 || Infinity)
  const whys = [...new Set((data.week.days[day] ?? []).flatMap((it) => (it.goalId ? [it.goalId] : [])))].sort(byRank).flatMap((id) => {
    const g = goalById(data, id)
    if (!g) return []
    const reward = g.block.children?.find((c) => c.type === 'reward' && !c.phaseId)
    const why = g.block.detail?.trim()
    return why || reward ? [{ id, name: g.name, why, reward: reward ? plainText(reward.text) : undefined }] : []
  })

  // One column everywhere: the goal strip at the top links to the board, which needs the full width.
  const today = (
    <div className="today-view">
      <header className="today-head">
        <h1>Today</h1>
        <span className="today-date">{now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
      </header>
      <GoalStrip />
      {live && <CarryOver now={now} day={day} />}
      {live ? (
        <TodoSection
          title={DAY_NAME[day]}
          blocks={data.week.days[day]}
          loc={{ kind: 'day', day }}
          capacity={hours * 60}
          className="today-list"
          hint="A quiet day. Add one small step toward a goal, or take the rest."
        />
      ) : (
        <p className="today-empty">Next week is up already. Plan it on This Week.</p>
      )}
      {live && <DueToday day={day} todayIso={todayIso} />}
      {live && whys.length > 0 && (
        <ul className="today-whys" aria-label="Why today's steps matter">
          {whys.map((w) => (
            <li key={w.id}>
              <button onClick={() => useStore.getState().setView({ name: 'goal', goalId: w.id })}>
                <b>{w.name}</b>
                {w.why && <span className="today-why">{w.why}</span>}
                {w.reward && <span className="today-for">For {w.reward}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {missed && <Checkin date={missed} day={dayKeyOf(parseISODate(missed))} label={daysAgo(todayIso, missed) === 1 ? `How did yesterday go?` : `How did ${DAY_NAME[dayKeyOf(parseISODate(missed))]} go?`} />}
      {checkinDue(data.settings, day, clockOf(now)) && <Checkin date={todayIso} day={day} label="How did today go?" />}
    </div>
  )
  return today
}

function Checkin({ date, day, label }: { date: string; day: Exclude<DayKey, 'notes'>; label: string }) {
  const data = useStore((s) => s.data)
  const setCheckin = useStore((s) => s.setCheckin)
  const [note, setNote] = useState('')
  const [noJournal, setNoJournal] = useState(false)
  const done = checkinOn(data, date)
  const goal = activeGoal(data, toISODate(new Date()))
  if (done?.skipped) return null
  if (done?.mood) {
    const share = goal && date >= data.week.start ? dayShare(data, goal.id, day) : 0
    const streak = checkinStreak(data, toISODate(new Date()))
    return (
      <section className="checkin done" aria-live="polite">
        <span>Checked in: {done.mood}.</span>
        {goal && share > 0 && <span> That moved {goal.name} {share}% along.</span>}
        {done.mood === 'rough' && <span> Tomorrow can be smaller: tick a step's smallest version and it counts.</span>}
        {streak > 1 && <span className="checkin-streak"> {streak} days in a row.</span>}
      </section>
    )
  }
  return (
    <section className="checkin" aria-label={label}>
      <h2>{label}</h2>
      <div className="checkin-moods" role="group" aria-label="Mood">
        {MOODS.map(([m, text]) => (
          <button
            key={m}
            className={'checkin-mood ' + m}
            onClick={() => {
              if (note.trim() && !journalLine(note.trim(), goal?.id)) return setNoJournal(true)
              setCheckin(date, { mood: m })
            }}
          >
            {text}
          </button>
        ))}
      </div>
      <textarea className="checkin-note" rows={2} placeholder="A line for the journal (optional)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="A line for the journal" />
      {noJournal && <p className="settings-note">There's no journal page to keep that line. Make one from New page, or clear the line to check in without it.</p>}
      <button className="checkin-skip" onClick={() => setCheckin(date, { skipped: true })}>
        Not today
      </button>
    </section>
  )
}

/** Yesterday's open to-dos, offered once on Today with one tap to bring them over. */
function CarryOver({ now, day }: { now: Date; day: Exclude<DayKey, 'notes'> }) {
  const data = useStore((s) => s.data)
  const moveMany = useStore((s) => s.moveMany)
  const left = leftFromYesterday(data, now)
  if (!left) return null
  const n = left.ids.length
  return (
    <div className="carry-over" role="status">
      <span>
        {n} open from {DAY_NAME[left.day]}
      </span>
      <button className="primary-btn" onClick={() => moveMany(left.ids.map((id) => ({ id, loc: { kind: 'day', day: left.day } })), { kind: 'day', day })}>
        Bring {n === 1 ? 'it' : 'them'} to today
      </button>
    </div>
  )
}

/** Steps due today that are still waiting on their goal: do one today, or tick it off. */
function DueToday({ day, todayIso }: { day: DayKey; todayIso: string }) {
  const data = useStore((s) => s.data)
  const { moveMany, updateBlock } = useStore.getState()
  const rank = rankedGoals(data).map((g) => g.id)
  const at = (id?: string) => (id && rank.includes(id) ? rank.indexOf(id) : rank.length)
  // Higher-ranked goals first; steps of no goal last.
  const due = dueOnPages(data.lists, todayIso).sort((a, b) => at(a.block.goalId) - at(b.block.goalId))
  if (!due.length) return null
  return (
    <section className="today-due" aria-labelledby="today-due-h">
      <h2 id="today-due-h">Due today</h2>
      <ul>
        {due.map(({ block, listId, parentId }) => {
          const loc = { kind: 'list' as const, listId }
          const goal = block.goalId ? goalById(data, block.goalId) : undefined
          return (
            <li key={block.id}>
              <button className="today-due-check" aria-label={`Mark ${plainText(block.text)} done`} onClick={() => updateBlock(loc, block.id, { done: true }, parentId)} />
              <span className="today-due-text">{plainText(block.text)}</span>
              {dueTime(block.due!) && <span className="due-chip">{dueTime(block.due!)}</span>}
              {goal && <span className="today-due-goal">{goal.name}</span>}
              <button className="link-btn" onClick={() => moveMany([{ id: block.id, loc, parentId }], { kind: 'day', day })}>
                Do today
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
