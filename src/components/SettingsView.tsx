import { DEFAULT_GOAL_WEEK_HOURS } from '../roadmap'
import { useEffect, useState, type ReactNode } from 'react'
import { GOAL_MARKERS, goalMarkerOf } from '../types'
import { goalTimeOn, type PlanDay } from '../schedule'
import { useStore, type SettingsTab } from '../store'
import { useSync } from '../sync'
import { DEFAULT_DAY_HOURS } from '../capacity'
import { ACCENTS, LOOKS, SYNC_DOT, THEMES, isHexColor } from './Sidebar'
import { CalendarSettings } from './CalendarSettings'
import { AccountSettings, SignInForm, buildLabel } from './AccountSettings'
import { AssistantSettings } from './AssistantSettings'
import { VOICE_NAMES, voiceModel } from '../voice'

/** Settings as a page with three tabs, so no tab needs a long scroll. Account comes first: signing in is what makes the planner follow you. */

const TABS: { id: SettingsTab; label: string }[] = [
  { id: 'account', label: 'Account' },
  { id: 'general', label: 'General' },
  { id: 'schedule', label: 'Schedule' },
]

const WEEKDAYS: [PlanDay, string][] = [
  ['mon', 'Monday'],
  ['tue', 'Tuesday'],
  ['wed', 'Wednesday'],
  ['thu', 'Thursday'],
  ['fri', 'Friday'],
]

export function SettingsView({ tab = 'account' }: { tab?: SettingsTab }) {
  const setView = useStore((s) => s.setView)
  const panelRequest = useStore((s) => s.panelRequest)
  const requestPanel = useStore((s) => s.requestPanel)
  const [calOpen, setCalOpen] = useState(false)
  const [geminiOpen, setGeminiOpen] = useState(false)
  const [syncOpen, setSyncOpen] = useState(false)

  // A tool asked for a connection panel: the sidebar brought us here, this opens it and clears the request.
  useEffect(() => {
    if (!panelRequest) return
    // oxlint-disable-next-line react/set-state-in-effect
    if (panelRequest === 'calendar') setCalOpen(true)
    if (panelRequest === 'voice') setGeminiOpen(true)
    if (panelRequest === 'sync' && useSync.getState().status !== 'signed-out') setSyncOpen(true)
    requestPanel(undefined)
  }, [panelRequest, requestPanel])

  return (
    <div className="view settings-view">
      <header className="goals-head">
        <h1>Settings</h1>
      </header>
      <div className="settings-tabs" role="tablist" aria-label="Settings">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            id={`settings-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="settings-panel"
            className={tab === t.id ? 'active' : ''}
            onClick={() => setView({ name: 'settings', tab: t.id })}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id="settings-panel" role="tabpanel" aria-labelledby={`settings-tab-${tab}`} className="settings-panel">
        {tab === 'account' && <AccountTab onCalendar={() => setCalOpen(true)} onVoice={() => setGeminiOpen(true)} onAccount={() => setSyncOpen(true)} />}
        {tab === 'general' && <GeneralTab />}
        {tab === 'schedule' && <ScheduleTab />}
      </div>
      {calOpen && <CalendarSettings onClose={() => setCalOpen(false)} />}
      {syncOpen && <AccountSettings onClose={() => setSyncOpen(false)} />}
      {geminiOpen && <AssistantSettings onClose={() => setGeminiOpen(false)} />}
    </div>
  )
}

function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="settings-card">
      {title && <h2>{title}</h2>}
      {children}
    </section>
  )
}

function Row({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="set-row">
      <div className="set-row-text">
        <div className="set-row-label">{label}</div>
        {hint && <div className="set-row-hint">{hint}</div>}
      </div>
      <div className="set-row-ctrl">{children}</div>
    </div>
  )
}

function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} className={'switch' + (on ? ' on' : '')} onClick={() => onChange(!on)}>
      <span />
    </button>
  )
}

function AccountTab({ onCalendar, onVoice, onAccount }: { onCalendar: () => void; onVoice: () => void; onAccount: () => void }) {
  const sync = useSync()
  const calendar = useStore((s) => s.data.settings.calendar)
  const voice = voiceModel(useStore((s) => s.data.settings))
  const setView = useStore((s) => s.setView)
  const current = useStore((s) => s.view)
  return (
    <>
      {sync.status === 'signed-out' && (
        <section className="settings-card signin-card">
          <h2 className="signin-title">
            <span className="sync-dot local" aria-hidden="true" />
            Your planner lives only on this device
          </h2>
          <p>Sign in to keep it the same on your phone, iPad and laptop, and to keep a copy if this browser is cleared. No password: you get an email with a link and a code.</p>
          <SignInForm compact onDone={() => undefined} onCancel={() => undefined} />
        </section>
      )}
      {sync.status !== 'signed-out' && sync.status !== 'unconfigured' && (
        <Card title="Account">
          <Row
            label={sync.email ?? 'Signed in'}
            hint={
              <>
                <span className={'cal-dot' + SYNC_DOT[sync.status]} /> {sync.status === 'error' ? 'Last sync failed' : sync.status === 'syncing' ? 'Syncing…' : 'Synced'}
              </>
            }
          >
            <button className="ghost-btn" onClick={onAccount}>
              Manage
            </button>
          </Row>
        </Card>
      )}
      <Card title="Connections">
        <Row label="Calendar sync" hint={calendar ? (calendar.provider === 'google' ? 'Google' : 'Outlook') : 'Off'}>
          <button className="ghost-btn" onClick={onCalendar}>
            {calendar ? 'Manage' : 'Set up'}
          </button>
        </Row>
        <Row label="Voice & chat" hint={voice ? VOICE_NAMES[voice.provider] : 'Off'}>
          <button className="ghost-btn" onClick={onVoice}>
            {voice ? 'Manage' : 'Set up'}
          </button>
        </Row>
      </Card>
      <Card title="Help">
        <Row label="How this works" hint="Goals, the week, and what the assistant can do">
          <button className="ghost-btn" onClick={() => setView({ name: 'guide', from: current })}>
            Open
          </button>
        </Row>
      </Card>
      <p className="settings-build" title="When the build running here was made">
        Build {buildLabel()}
      </p>
    </>
  )
}

function GeneralTab() {
  const settings = useStore((s) => s.data.settings)
  const setAccent = useStore((s) => s.setAccent)
  const setTheme = useStore((s) => s.setTheme)
  const setLook = useStore((s) => s.setLook)
  const setGoalMarker = useStore((s) => s.setGoalMarker)
  const setDoneToTop = useStore((s) => s.setDoneToTop)
  const setHideMeetingTimes = useStore((s) => s.setHideMeetingTimes)
  const customAccent = isHexColor(settings.accent)
  return (
    <>
      <Card title="Appearance">
        <Row label="Accent">
          <div className="swatches big" role="group" aria-label="Accent color">
            {ACCENTS.map((a) => (
              <button key={a.id} className={'swatch' + (settings.accent === a.id ? ' active' : '')} style={{ background: a.color }} aria-label={a.id} onClick={() => setAccent(a.id)} />
            ))}
            {/* Any color: the native picker sits invisibly over a rainbow swatch, which takes the chosen color once set. */}
            <span className={'swatch custom' + (customAccent ? ' active' : '')} style={customAccent ? { background: settings.accent } : undefined} title="Custom color">
              <input
                type="color"
                aria-label="Custom accent color"
                value={customAccent ? settings.accent : (ACCENTS.find((a) => a.id === settings.accent)?.color ?? '#5b5bd6')}
                onInput={(e) => setAccent(e.currentTarget.value)}
              />
            </span>
          </div>
        </Row>
        <Row label="Style">
          <div className="theme-seg" role="group" aria-label="Look">
            {LOOKS.map((l) => (
              <button key={l.id} className={'look-' + l.id + ((settings.look ?? 'clean') === l.id ? ' active' : '')} onClick={() => setLook(l.id)}>
                {l.label}
              </button>
            ))}
          </div>
        </Row>
        <Row label="Theme">
          <div className="theme-seg" role="group" aria-label="Theme">
            {THEMES.map((t) => (
              <button key={t.id} className={settings.theme === t.id ? 'active' : ''} onClick={() => setTheme(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
        </Row>
        <Row label="Goal labels">
          <div className="theme-seg" role="group" aria-label="How items show their goal">
            {GOAL_MARKERS.map((m) => (
              <button key={m.id} className={goalMarkerOf(settings.goalMarker) === m.id ? 'active' : ''} onClick={() => setGoalMarker(m.id)}>
                {m.label}
              </button>
            ))}
          </div>
        </Row>
      </Card>
      <Card title="Lists">
        <Row label="Checked-off items rise to the top">
          <Switch on={!!settings.doneToTop} label="Checked-off items rise to the top" onChange={setDoneToTop} />
        </Row>
        <Row label="Show meeting times">
          <Switch on={!settings.hideMeetingTimes} label="Show meeting times" onChange={(on) => setHideMeetingTimes(!on)} />
        </Row>
      </Card>
    </>
  )
}

/** A time field that keeps what is typed and saves on leaving it, so a half-typed time never resets. */
function TimeInput({ value, label, onCommit }: { value: string; label: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value)
  const [prev, setPrev] = useState(value)
  if (value !== prev) {
    setPrev(value)
    setDraft(value)
  }
  return <input className="cap-input time" type="time" aria-label={label} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => draft !== value && onCommit(draft)} />
}

function ScheduleTab() {
  const settings = useStore((s) => s.data.settings)
  const setDayHours = useStore((s) => s.setDayHours)
  const setSchedule = useStore((s) => s.setSchedule)
  const times = WEEKDAYS.map(([k]) => goalTimeOn(settings, k) ?? '')
  // One weekday time while they all agree; each day on its own once they differ, or when asked for.
  const [perDay, setPerDay] = useState(() => times.some((t) => t !== times[0]))
  const setTimes = (days: PlanDay[], v: string) => {
    const next = { ...settings.goalTimes }
    for (const d of days) next[d] = v
    setSchedule({ goalTimes: next })
  }
  return (
    <>
      <Card title="Goal time">
        {perDay ? (
          WEEKDAYS.map(([k, label]) => (
            <Row key={k} label={label}>
              <TimeInput value={goalTimeOn(settings, k) ?? ''} label={`Goal time on ${label}`} onCommit={(v) => setTimes([k], v)} />
            </Row>
          ))
        ) : (
          <Row label="Weekdays">
            <TimeInput value={times[0]} label="Goal time on weekdays" onCommit={(v) => setTimes(WEEKDAYS.map(([k]) => k), v)} />
          </Row>
        )}
        <Row label="Weekend">
          <TimeInput value={goalTimeOn(settings, 'weekend') ?? ''} label="Goal time on the weekend" onCommit={(v) => setTimes(['weekend'], v)} />
        </Row>
        <div className="set-foot">
          <button
            className="link-btn"
            onClick={() => {
              // Back to one time: every weekday takes Monday's.
              if (perDay) setTimes(WEEKDAYS.map(([k]) => k), times[0])
              setPerDay(!perDay)
            }}
          >
            {perDay ? 'Same every weekday' : 'Different each day'}
          </button>
          <span className="set-row-hint">Leave a time empty for no goal time that day.</span>
        </div>
      </Card>
      <Card title="Capacity">
        <Row label="Hours of work in a weekday">
          <input
            className="cap-input"
            type="number"
            aria-label="Hours of work in a weekday"
            min={1}
            max={16}
            step={0.5}
            value={settings.dayHours ?? DEFAULT_DAY_HOURS}
            onChange={(e) => {
              const n = Number(e.target.value)
              if (n >= 1 && n <= 16) setDayHours(n === DEFAULT_DAY_HOURS ? undefined : n)
            }}
          />
        </Row>
        <Row label="Hours for goals and life on the weekend">
          <input
            className="cap-input"
            type="number"
            aria-label="Hours for goals and life on the weekend"
            min={0}
            max={16}
            step={0.5}
            value={settings.weekendHours ?? settings.dayHours ?? DEFAULT_DAY_HOURS}
            onChange={(e) => {
              if (e.target.value === '') return setSchedule({ weekendHours: undefined })
              const n = Number(e.target.value)
              if (n >= 0 && n <= 16) setSchedule({ weekendHours: n })
            }}
          />
        </Row>
        <Row label="Hours a week for goals" hint="The roadmap's load line.">
          <input
            className="cap-input"
            type="number"
            aria-label="Hours a week for goals"
            min={1}
            max={80}
            step={0.5}
            value={settings.goalWeekHours ?? DEFAULT_GOAL_WEEK_HOURS}
            onChange={(e) => {
              const n = Number(e.target.value)
              if (n >= 1 && n <= 80) setSchedule({ goalWeekHours: n === DEFAULT_GOAL_WEEK_HOURS ? undefined : n })
            }}
          />
        </Row>
      </Card>
      <Card title="Reminders">
        <Row label="Notifications" hint="Timed to-dos and meetings at their time, plus goal time and the check-in. While the app is open.">
          <Switch
            on={!!settings.reminders}
            label="Notifications"
            onChange={async (on) => {
              if (!on) return setSchedule({ reminders: false })
              if (typeof Notification === 'undefined') return
              const ok = Notification.permission === 'granted' || (await Notification.requestPermission()) === 'granted'
              setSchedule({ reminders: ok })
            }}
          />
        </Row>
      </Card>
    </>
  )
}
