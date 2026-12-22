import type { SupabaseClient } from '@supabase/supabase-js'
import type { AppData } from '../../src/types'

export interface Version {
  id: number
  tool: string
  summary: string
  before: AppData
  after: AppData
}

/** Where the planner document and its earlier versions live. */
export interface PlannerStore {
  read(): Promise<AppData | null>
  /** Saves only if the stored document still carries `expected` as its stamp; false when it moved on. */
  write(doc: AppData, expected: number | undefined): Promise<boolean>
  remember(version: Omit<Version, 'id'>): Promise<void>
  latest(): Promise<Version | null>
  forget(id: number): Promise<void>
}

export const KEEP_VERSIONS = 20

export class SupabasePlannerStore implements PlannerStore {
  constructor(
    private readonly db: SupabaseClient,
    private readonly userId: string,
  ) {}

  async read() {
    const { data, error } = await this.db.from('planners').select('data').eq('user_id', this.userId).maybeSingle()
    if (error) throw new Error(`Could not read the planner: ${error.message}`)
    return (data?.data as AppData | undefined) ?? null
  }

  async write(doc: AppData, expected: number | undefined) {
    const update = this.db
      .from('planners')
      .update({ data: doc, updated_at: new Date().toISOString() })
      .eq('user_id', this.userId)
    const guarded = expected == null ? update.is('data->>updatedAt', null) : update.eq('data->>updatedAt', String(expected))
    const { data, error } = await guarded.select('user_id')
    if (error) throw new Error(`Could not save the planner: ${error.message}`)
    return data.length > 0
  }

  async remember(version: Omit<Version, 'id'>) {
    const { error } = await this.db.from('planner_history').insert({ user_id: this.userId, ...version })
    if (error) throw new Error(error.message)
    const old = await this.db
      .from('planner_history')
      .select('id')
      .eq('user_id', this.userId)
      .order('id', { ascending: false })
      .range(KEEP_VERSIONS, KEEP_VERSIONS + 100)
    if (old.data?.length) await this.db.from('planner_history').delete().in('id', old.data.map((row) => row.id))
  }

  async latest() {
    const { data, error } = await this.db
      .from('planner_history')
      .select('id, tool, summary, before, after')
      .eq('user_id', this.userId)
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (error) throw new Error(`Could not read the undo history: ${error.message}`)
    return data as Version | null
  }

  async forget(id: number) {
    const { error } = await this.db.from('planner_history').delete().eq('id', id)
    if (error) throw new Error(`Could not update the undo history: ${error.message}`)
  }
}
