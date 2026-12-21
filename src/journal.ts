import { useStore, type Loc } from './store'
import { toISODate } from './week'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** The entry for `day` on a journal page, made from its template when there is none yet. */
export function openEntry(listId: string, day: string): Loc | undefined {
  const entries = () => useStore.getState().data.lists.find((l) => l.id === listId)?.entries ?? []
  let entry = entries().find((e) => e.date === day)
  if (!entry) {
    const { addJournalEntry, updateEntryDate } = useStore.getState()
    addJournalEntry(listId)
    entry = entries()[0]
    if (entry && entry.date !== day) updateEntryDate(listId, entry.id, day)
  }
  return entry ? { kind: 'entry', listId, entryId: entry.id } : undefined
}

/** Write a line in today's entry of the first journal page, linked to a goal when given. False with no journal page. */
export function journalLine(text: string, goalId?: string, day = toISODate(new Date())): boolean {
  const page = useStore.getState().data.lists.find((l) => l.kind === 'journal')
  if (!page) return false
  const loc = openEntry(page.id, day)
  if (!loc) return false
  useStore.getState().addBlock(loc, esc(text), 'text', undefined, goalId ? { goalId } : {})
  return true
}
