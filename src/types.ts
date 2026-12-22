/**
 * `rule` is a divider: a line across the page with no text of its own. `calendar` is a month
 * calendar dropped into a page: it holds no text either, and shows the page's dated items (its
 * `schedule`), so a page keeps one. `reward` and `phase` sit under a goal: what reaching it brings,
 * and the stages on the way.
 */
export type BlockType = 'todo' | 'bullet' | 'number' | 'toggle' | 'h1' | 'h2' | 'text' | 'image' | 'table' | 'goal' | 'rule' | 'calendar' | 'reward' | 'phase'

/** Where a line's text sits; absent → left. */
export type Align = 'center' | 'right'

export interface Block {
  id: string
  type: BlockType
  /** Inline HTML from the editor (bold/italic/strike/underline/code/link/color). */
  text: string
  /** To-dos only. */
  done?: boolean
  /** Toggles only. */
  collapsed?: boolean
  /** Toggles only: nested blocks. */
  children?: Block[]
  /** True when this item was copied forward from an unfinished item last week. */
  carried?: boolean
  /** Rollovers this to-do has sat through without getting done. */
  carries?: number
  /** Calendar event this to-do was imported from (dedupe key). */
  eventId?: string
  /**
   * The day the calendar had that event on at the last import. A later import that finds it on
   * another day knows the meeting was rescheduled; a block sitting somewhere else than this was
   * moved by hand, and is left where it was put.
   */
  eventDay?: DayKey
  /** Board card property values, keyed by the board's CardFieldDef id. */
  fields?: Record<string, string>
  /** Routine this to-do is an instance of; instances come back every week. */
  routineId?: string
  /** How long this will take, in minutes: an estimate on a to-do, or a meeting's length from the calendar. */
  minutes?: number
  /** Images: the picture, a data URL until sync hosts it or a web URL; `text` is the caption. */
  src?: string
  /** A goal's vision board item: an image (with `src`) or a quote (text). Lives among the goal's children. */
  vision?: boolean
  /** Phases only: the phase this one sits inside (a group such as a semester or a milestone); one level deep. */
  phaseParent?: string
  /** Phases only: when the stage is planned to run, local ISO dates. Optional. */
  phaseStart?: string
  phaseEnd?: string
  /** Tables: cell HTML, row by row. */
  rows?: string[][]
  /** Tables: the first row is a header. */
  header?: boolean
  align?: Align
  /** Goals only: index into the tag palette; absent → a colour derived from the id. */
  hue?: number
  /** The goal this item serves, by the goal block's id. Optional; most items have none. */
  goalId?: string
  /** The phase (a `phase` block under its goal) this step belongs to. */
  phaseId?: string
  /** Goals only: ISO date to reach it by. A goal's cover picture is its `src`. */
  target?: string
  /** Goals only: the cover's vertical crop, 0–100. */
  pos?: number
  /** Goals only: minutes a week set aside for it. */
  budget?: number
  /** Goals only: the date it was reached (yyyy-mm-dd). */
  achieved?: string
  /** Goals only: put aside for now; out of Today, the week strip and proposals. */
  paused?: boolean
  /** To-dos: the smallest version that still counts ("5 flashcards"). */
  min?: string
  /** To-dos: done by its smallest version. */
  minDone?: boolean
  /** To-dos placed on a day: the time of day it is planned for, HH:MM. */
  at?: string
  /** To-dos: a fixed date it happens or is due by (an exam, a submission), local ISO. Optional. */
  due?: string
  /** Rewards and goals: one line on why it matters. Plain text, never HTML. */
  detail?: string
  /** Prep to-dos: the meeting (its eventId) this one prepares for, so it is never added twice. */
  prepFor?: string
}

/**
 * Card field kinds. `estimate` holds a number of working days; `depends` holds ids of other cards
 * on the same board (CSV) that must finish first. Both feed the Gantt planners, workback and forward.
 */
export type CardFieldType = 'text' | 'date' | 'person' | 'tags' | 'estimate' | 'depends'

/** A board-level tag; cards reference tags by id (CSV in the field value). */
export interface BoardTag {
  id: string
  name: string
  color: string
  /** Social pages: posts a week aimed at on this platform. */
  target?: number
}

/** One property in a board's card template. */
export interface CardFieldDef {
  id: string
  name: string
  type: CardFieldType
}

export interface Meeting {
  id: string
  title: string
  start: Date
  /** Absent for all-day events and providers that gave none. */
  end?: Date
  allDay: boolean
}

export type CalendarProvider = 'google' | 'outlook'

export interface CalendarConfig {
  provider: CalendarProvider
  clientId: string
  /** Week start (ISO) of the last successful import. */
  lastImport?: string
}

export const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'weekend', 'notes'] as const
export type DayKey = (typeof DAY_KEYS)[number]

export const WEEKDAYS: { key: DayKey; label: string; offset: number }[] = [
  { key: 'mon', label: 'Monday', offset: 0 },
  { key: 'tue', label: 'Tuesday', offset: 1 },
  { key: 'wed', label: 'Wednesday', offset: 2 },
  { key: 'thu', label: 'Thursday', offset: 3 },
  { key: 'fri', label: 'Friday', offset: 4 },
]

export interface Week {
  id: string
  /** ISO date (yyyy-mm-dd) of the week's Monday. */
  start: string
  days: Record<DayKey, Block[]>
  /** Archived weeks: true once the Monday review of this week has been finished. */
  reviewed?: boolean
  /** One line under the title: what this week is for. */
  intention?: string
  /** End-of-day check-ins, by day. */
  /** Older check-ins, by week column; new ones go to AppData.checkins by date. */
  checkins?: Partial<Record<DayKey, Checkin>>
}

export type Mood = 'great' | 'ok' | 'rough'

export interface Checkin {
  mood?: Mood
  /** True when the person waved the check-in away; it is not offered again. */
  skipped?: boolean
}

export type PageKind = 'list' | 'doc' | 'journal' | 'board' | 'gantt' | 'social'

export interface JournalEntry {
  id: string
  /** ISO date (yyyy-mm-dd). */
  date: string
  blocks: Block[]
}

export interface BoardColumn {
  id: string
  name: string
  blocks: Block[]
}

export interface GanttTask {
  id: string
  name: string
  /** ISO dates (yyyy-mm-dd), inclusive. */
  start: string
  end: string
  /** Index into TASK_HUES; stays with the task so bars keep their color when rows come and go. */
  hue?: number
  /** Board card this task was built from by a workback, so a re-run updates it in place. */
  cardId?: string
  /** Tasks on the same page that must finish before this one starts; drawn as connectors. */
  dependsOn?: string[]
}

export interface List {
  id: string
  name: string
  /** Page template; absent → 'list'. */
  kind?: PageKind
  items: Block[]
  /** Journal pages: entries, newest first. */
  entries?: JournalEntry[]
  /** Journal pages: blocks that seed each new entry. */
  template?: Block[]
  /** Board pages: kanban columns. */
  columns?: BoardColumn[]
  /** Board pages: the editable card template — fields every card shows. */
  cardFields?: CardFieldDef[]
  /** Board pages: the tag palette cards pick from. */
  tags?: BoardTag[]
  /** Gantt pages: scheduled tasks. */
  tasks?: GanttTask[]
  /**
   * Blocks by ISO date. Social pages: posts by the day they go out (`items` holds the ideas and
   * drafts not yet on a day). Document pages: the items on the page's calendar block.
   */
  schedule?: Record<string, Block[]>
  /** Social pages: how much of the calendar shows; absent → the month ahead. */
  calendar?: 'week' | 'month'
  /**
   * Gantt pages built from a board: the board, and the date the plan was anchored to: `due` for a
   * workback, `start` for a forward plan. The key predates forward plans.
   */
  workback?: { boardId: string; due?: string; start?: string }
  /** Per-page cover image (data URL or Unsplash URL) and vertical crop. */
  cover?: string
  coverPos?: number
  coverCredit?: CoverCredit
  /** True → no cover banner on this page (the image, if any, is kept). */
  coverHidden?: boolean
  /** Sidebar folder this page lives in; absent → top level. */
  folderId?: string
  /** True → this page's Goal blocks are goals items can link to. Any number of pages can carry it. */
  goals?: boolean
}

export type Theme = 'light' | 'system' | 'dark'

/** Attribution for an Unsplash cover, per their API guidelines. */
export interface CoverCredit {
  name: string
  url: string
}
/** The look the planner wears: 'clean' is the paper design, 'modern' the dark-first tonal one. */
export type Look = 'clean' | 'modern'

/** How an item shows the goal it is linked to; 'none' keeps the link but shows nothing. */
export type GoalMarker = 'tag' | 'plain' | 'dot' | 'none'

export const GOAL_MARKERS: { id: GoalMarker; label: string }[] = [
  { id: 'tag', label: 'Tag' },
  { id: 'plain', label: 'Plain' },
  { id: 'dot', label: 'Dot' },
  { id: 'none', label: 'None' },
]

/** The saved marker, or the default for anything unset or retired (the old "eyebrow" style). */
export const goalMarkerOf = (value: string | undefined): GoalMarker =>
  GOAL_MARKERS.some((m) => m.id === value) ? (value as GoalMarker) : 'tag'

export interface Settings {
  /** A preset id from ACCENTS, or a custom #rrggbb from the color picker. */
  accent: string
  theme: Theme
  /** Which look the planner wears; absent → clean. */
  look?: Look
  /** Data URL of an uploaded cover image; absent → placeholder art. */
  cover?: string
  /** Vertical crop of the cover image, 0 (top) – 100 (bottom). */
  coverPos?: number
  /** True → no cover banner at all (the image, if any, is kept for later). */
  coverHidden?: boolean
  calendar?: CalendarConfig
  /** Anthropic API key for screenshot imports; stored locally only. */
  anthropicKey?: string
  /** Unsplash access key for cover search; stored locally only. */
  unsplashKey?: string
  /** Gemini API key for live voice and cobrowsing help; stored locally only. */
  geminiKey?: string
  /** OpenAI key for voice and chat; local-only, like the Gemini key. */
  openaiKey?: string
  /** Which model voice and chat use when both keys are set; absent → Gemini. */
  voiceProvider?: 'gemini' | 'openai'
  coverCredit?: CoverCredit
  /** Hours of work a weekday holds, for the capacity readout; absent → 8. */
  dayHours?: number
  /** Hours the weekend holds for planning; absent → the weekday hours. */
  weekendHours?: number
  /** Goal time per day as HH:MM; '' means none that day; absent → the default (src/schedule.ts). */
  goalTimes?: Partial<Record<'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'weekend', string>>
  /** Hours a week for goal work, the roadmap's load line; absent → 7. */
  goalWeekHours?: number
  /** Goal ids, most important first; goals not listed follow in page order. */
  goalRank?: string[]
  /** Notifications for timed items, goal time and check-in while the app is open. */
  reminders?: boolean
  /** Working hours on weekdays, HH:MM; no goal nudges inside them. */
  /** Legacy: work hours, no longer read. */
  workHours?: { start: string; end: string }
  /** The one goals page from before pages carried `goals` themselves; still counts as a goals page. */
  goalsPageId?: string
  /** How a linked item shows its goal; absent → tag. */
  goalMarker?: GoalMarker
  /** True → a to-do rises to the top of its list when checked off (src/order.ts); absent → it stays put. */
  doneToTop?: boolean
  /** True → imported meetings show their title only; absent → the time is shown ahead of it. The time stays in the item. */
  hideMeetingTimes?: boolean
}

export interface Folder {
  id: string
  name: string
}

/** The days a routine can land on: the five weekdays, and the weekend as one. */
export type RoutineDay = Exclude<DayKey, 'notes'>

/** A to-do that comes back on a schedule. Each day gets its own instance. */
export interface Routine {
  id: string
  text: string
  /** Monday to Friday, or the days listed in `days`. */
  repeat: 'weekdays' | 'custom'
  /** Which days, when `repeat` is 'custom'; in week order. */
  days?: RoutineDay[]
  /** Every instance takes this long; absent → no estimate. */
  minutes?: number
  /** Every instance serves this goal. */
  goalId?: string
}

export interface AppData {
  version: 1
  /** When this document last changed on any device (ms since epoch); newer wins when syncing. */
  updatedAt?: number
  week: Week
  archive: Week[]
  lists: List[]
  folders: Folder[]
  /** Sidebar order of the top-level pages and folders, by id; anything missing comes after, pages first. */
  order?: string[]
  routines: Routine[]
  settings: Settings
  /** End-of-day check-ins by ISO date; they outlive the week they were made in. */
  checkins?: Record<string, Checkin>
}
