import type { AppData } from './types'
import { useStore, type View } from './store'

/**
 * Each view has an address: /today, /week, /goals[/roadmap], /goal/<id>[/roadmap], /page/<id>, /archive/<id>, /guide, /settings[/general|/schedule].
 * The address bar follows the view, back and forward move between views, and a reload or a
 * bookmark opens the same view. The root shows the week, as the app always has.
 */

/** "Read 12 books" → "read-12-books". */
const slug = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48)

/** The readable name, then the id's first 8 characters: renaming changes the words, never which page it opens. */
const named = (name: string, id: string) => {
  const s = slug(name)
  const short = id.replace(/-/g, '').slice(0, 8)
  return s ? `${s}-${short}` : short
}

/** The id an address part names: the last dash-free piece is the start of the id. */
const shortOf = (part: string) => part.split('-').pop() ?? ''
const matches = (id: string, part: string) => {
  const short = shortOf(part)
  return !!short && (id === part || id.replace(/-/g, '').startsWith(short))
}

const goalName = (data: AppData, id: string) => {
  for (const l of data.lists) for (const b of l.items) if (b.id === id) return b.text
  return ''
}

export function viewToPath(view: View, data?: AppData): string {
  switch (view.name) {
    case 'week':
      return '/week'
    case 'today':
      return '/today'
    case 'goals':
      return view.roadmap ? '/goals/roadmap' : '/goals'
    case 'guide':
      return '/guide'
    case 'settings':
      return view.tab && view.tab !== 'account' ? `/settings/${view.tab}` : '/settings'
    case 'goal':
      return `/goal/${named(data ? goalName(data, view.goalId) : '', view.goalId)}${view.roadmap ? '/roadmap' : ''}`
    case 'list':
      return `/page/${named(data?.lists.find((l) => l.id === view.listId)?.name ?? '', view.listId)}`
    case 'archive':
      return `/week/${data?.archive.find((w) => w.id === view.weekId)?.start ?? view.weekId}`
  }
}

/** The view an address names, or undefined when it names nothing that exists (the caller keeps its view). */
export function pathToView(path: string, data: AppData): View | undefined {
  const [, head = '', rawPart, sub] = path.replace(/\/+$/, '').split('/')
  const part = rawPart ? decodeURIComponent(rawPart) : ''
  switch (head) {
    case '':
      return { name: 'week' }
    case 'week': {
      if (!part) return { name: 'week' }
      const w = data.archive.find((x) => x.start === part || x.id === part)
      return w ? { name: 'archive', weekId: w.id } : part === data.week.start ? { name: 'week' } : undefined
    }
    case 'today':
      return { name: 'today' }
    case 'goals':
      return part === 'roadmap' ? { name: 'goals', roadmap: true } : { name: 'goals' }
    case 'guide':
      return { name: 'guide' }
    case 'settings':
      if (!part) return { name: 'settings' }
      return part === 'general' || part === 'schedule' || part === 'account' ? { name: 'settings', tab: part } : undefined
    case 'page': {
      const l = data.lists.find((x) => matches(x.id, part))
      // A page that stores goals opens as Goals, the one screen for them.
      return l ? (l.goals ? { name: 'goals' } : { name: 'list', listId: l.id }) : undefined
    }
    case 'goal':
      for (const l of data.lists) for (const b of l.items) if (b.type === 'goal' && matches(b.id, part)) return sub === 'roadmap' ? { name: 'goal', goalId: b.id, roadmap: true } : { name: 'goal', goalId: b.id }
      return undefined
  }
  return undefined
}

/** Keep the address and the view in step, both ways. Call once, after the first view is set. */
export function startRouting() {
  let fromHistory = false
  useStore.subscribe((s, prev) => {
    if (fromHistory) return
    const path = viewToPath(s.view, s.data)
    if (path === location.pathname) return
    // A new view is a step back can return to; a rename of the page in view just corrects the address.
    if (s.view !== prev.view) history.pushState(null, '', path)
    else history.replaceState(history.state, '', path)
  })
  window.addEventListener('popstate', () => {
    const view = pathToView(location.pathname, useStore.getState().data) ?? { name: 'week' }
    fromHistory = true
    useStore.getState().setView(view)
    fromHistory = false
  })
}
