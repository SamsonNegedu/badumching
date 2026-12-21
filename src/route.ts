import type { AppData } from './types'
import { useStore, type View } from './store'

/**
 * Each view has an address: /today, /week, /goals, /goal/<id>, /page/<id>, /archive/<id>, /guide.
 * The address bar follows the view, back and forward move between views, and a reload or a
 * bookmark opens the same view. The root shows the week, as the app always has.
 */

export function viewToPath(view: View): string {
  switch (view.name) {
    case 'week':
      return '/week'
    case 'today':
      return '/today'
    case 'goals':
      return '/goals'
    case 'guide':
      return '/guide'
    case 'goal':
      return `/goal/${encodeURIComponent(view.goalId)}`
    case 'list':
      return `/page/${encodeURIComponent(view.listId)}`
    case 'archive':
      return `/archive/${encodeURIComponent(view.weekId)}`
  }
}

/** The view an address names, or undefined when it names nothing that exists (the caller keeps its view). */
export function pathToView(path: string, data: AppData): View | undefined {
  const [, head = '', rawId] = path.replace(/\/+$/, '').split('/')
  const id = rawId ? decodeURIComponent(rawId) : ''
  switch (head) {
    case '':
    case 'week':
      return { name: 'week' }
    case 'today':
      return { name: 'today' }
    case 'goals':
      return { name: 'goals' }
    case 'guide':
      return { name: 'guide' }
    case 'page':
      return data.lists.some((l) => l.id === id) ? { name: 'list', listId: id } : undefined
    case 'archive':
      return data.archive.some((w) => w.id === id) ? { name: 'archive', weekId: id } : undefined
    case 'goal':
      return data.lists.some((l) => l.items.some((b) => b.type === 'goal' && b.id === id)) ? { name: 'goal', goalId: id } : undefined
  }
  return undefined
}

/** Keep the address and the view in step, both ways. Call once, after the first view is set. */
export function startRouting() {
  let fromHistory = false
  useStore.subscribe((s, prev) => {
    if (s.view === prev.view || fromHistory) return
    const path = viewToPath(s.view)
    if (path !== location.pathname) history.pushState(null, '', path)
  })
  window.addEventListener('popstate', () => {
    const view = pathToView(location.pathname, useStore.getState().data) ?? { name: 'week' }
    fromHistory = true
    useStore.getState().setView(view)
    fromHistory = false
  })
}
