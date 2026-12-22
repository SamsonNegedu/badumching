import './browser'
import { mergeDocs } from '../../src/merge'
import { useStore } from '../../src/store'
import { TOOL_SPECS, ToolError, clipOutput, type ToolSpec } from '../../src/webmcp'
import { migrate, rolloverIfNeeded } from '../../src/week'
import type { AppData } from '../../src/types'
import type { PlannerStore } from './planner.store'

/** Tools that only move the screen, and the in-memory undo that the server replaces with a stored one. */
const LEFT_OUT = new Set(['open_view', 'open_settings', 'undo_last', 'redo_last'])
const ATTEMPTS = 5

const UNDO: Pick<ToolSpec, 'name' | 'description' | 'inputSchema' | 'annotations'> = {
  name: 'undo_last',
  description:
    'Put back the last change made through these tools, whole. Edits made elsewhere since are kept. Call again to undo the change before that (the last 20 are remembered).',
  inputSchema: { type: 'object', properties: {} },
}

export interface ToolResult {
  text: string
  isError: boolean
}

const stamp = (doc: AppData) => doc.updatedAt
const after = (doc: AppData) => Math.max(Date.now(), (doc.updatedAt ?? 0) + 1)
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/**
 * Runs the planner's tools against the caller's cloud document: read, run, save only if nobody saved in
 * between, and otherwise run again on the newer copy. The tools work on one shared store, so calls
 * are taken one at a time.
 */
export class PlannerService {
  private queue: Promise<unknown> = Promise.resolve()

  tools() {
    const shared = TOOL_SPECS.filter((s) => !LEFT_OUT.has(s.name))
    return [...shared, UNDO].map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, annotations }))
  }

  /** `store` is the caller's own: it can reach nobody else's planner. */
  call(store: PlannerStore, name: string, args: Record<string, unknown>): Promise<ToolResult> {
    const run = this.queue.then(() => this.run(store, name, args)).catch((e: unknown) => ({ text: message(e), isError: true }))
    this.queue = run
    return run
  }

  private async load(store: PlannerStore): Promise<AppData> {
    const doc = await store.read()
    if (!doc) throw new ToolError('No planner found. Open badumching, sign in under Sync, then try again.')
    return doc
  }

  private async run(store: PlannerStore, name: string, args: Record<string, unknown>): Promise<ToolResult> {
    if (name === UNDO.name) return this.undo(store)
    const spec = TOOL_SPECS.find((s) => s.name === name && !LEFT_OUT.has(s.name))
    if (!spec) throw new ToolError(`No tool called "${name}".`)

    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const remote = await this.load(store)
      const current = rolloverIfNeeded(migrate(remote))
      // The tools share one in-memory planner: nothing from the last caller may carry over.
      useStore.setState(useStore.getInitialState(), true)
      useStore.getState().replaceData(current)

      let result: ToolResult
      try {
        result = { text: clipOutput(String(await spec.execute(args))), isError: false }
      } catch (e) {
        // What a failed call did get done is saved too, so it can be undone.
        result = { text: message(e), isError: true }
      }

      const next = useStore.getState().data
      const changed = next !== current
      // A read saves nothing, not even a rollover: the next change or the web app does that.
      if (!changed) return result
      const saved = { ...next, updatedAt: after(remote) }
      if (!(await store.write(saved, stamp(remote)))) continue
      try {
        await store.remember({ tool: name, summary: result.text.split('\n')[0], before: current, after: saved })
      } catch (e) {
        result = { ...result, text: `${result.text}\n(Saved, but this change can't be undone: ${message(e)})` }
      }
      return result
    }
    throw new ToolError('The planner kept changing elsewhere, so nothing was saved. Try again.')
  }

  private async undo(store: PlannerStore): Promise<ToolResult> {
    const version = await store.latest()
    if (!version) return { text: 'Nothing to put back.', isError: false }
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const current = await this.load(store)
      const untouched = current.updatedAt === version.after.updatedAt
      // Edited since: take back only what the tool changed (base: its result, ours: the undo, theirs: now).
      const restored = untouched ? version.before : mergeDocs(version.after, version.before, current)
      if (!(await store.write({ ...restored, updatedAt: after(current) }, stamp(current)))) continue
      await store.forget(version.id)
      return { text: `Put back: ${version.summary.replace(/[.:]$/, '')}.${untouched ? '' : ' Edits made since were kept.'}`, isError: false }
    }
    throw new ToolError('The planner kept changing elsewhere, so nothing was undone. Try again.')
  }
}
