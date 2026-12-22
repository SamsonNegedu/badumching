import '../src/browser'
import { describe, expect, it, beforeEach } from 'vitest'
import { NestFactory } from '@nestjs/core'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { AppModule } from '../src/app.module'
import { signedIn } from '../src/auth'
import { loadConfig } from '../src/config'
import { PlannerService } from '../src/planner.service'
import type { PlannerStore, Version } from '../src/planner.store'
import { defaultData } from '../../src/store'
import type { AppData, Block } from '../../src/types'

const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T
const todo = (id: string, text: string): Block => ({ id, type: 'todo', text, done: false })

class MemoryStore implements PlannerStore {
  doc: AppData | null = { ...defaultData(), updatedAt: 1 }
  versions: Version[] = []
  writes = 0
  /** Runs just before a save, to play another device saving first. */
  interfere?: () => void
  async read() {
    return this.doc && copy(this.doc)
  }
  async write(doc: AppData, expected: number | undefined) {
    this.interfere?.()
    this.interfere = undefined
    if (this.doc?.updatedAt !== expected) return false
    this.doc = copy(doc)
    this.writes++
    return true
  }
  async remember(v: Omit<Version, 'id'>) {
    this.versions.push({ id: this.versions.length + 1, ...copy(v) })
  }
  async latest() {
    return this.versions.at(-1) ?? null
  }
  async forget(id: number) {
    this.versions = this.versions.filter((v) => v.id !== id)
  }
}

const monday = (s: MemoryStore) => s.doc!.week.days.mon.map((b) => b.text)
const elsewhere = (s: MemoryStore, block: Block) => {
  const doc = copy(s.doc!)
  doc.week.days.mon.push(block)
  s.doc = { ...doc, updatedAt: doc.updatedAt! + 1000 }
}

let store: MemoryStore
let planner: PlannerService
beforeEach(() => {
  store = new MemoryStore()
  planner = new PlannerService()
})
const call = (name: string, args: Record<string, unknown> = {}, as: PlannerStore = store) => planner.call(as, name, args)
const add = (text: string, as: PlannerStore = store) => planner.call(as, 'add_items', { items: [{ text, where: 'Monday' }] })

describe('planner service', () => {
  it('adds and reads back', async () => {
    expect((await add('Call the bank')).isError).toBe(false)
    expect(monday(store)).toContain('Call the bank')
    expect((await call('get_items', { where: 'Monday' })).text).toContain('Call the bank')
    expect(store.writes).toBe(1)
  })

  it('leaves out screen tools and keeps undo', () => {
    const names = planner.tools().map((t) => t.name)
    expect(names).toContain('undo_last')
    expect(names).not.toContain('open_view')
    expect(names).not.toContain('redo_last')
  })

  it('reruns on a newer copy when another device saved first', async () => {
    store.interfere = () => elsewhere(store, todo('other', 'From the phone'))
    await add('From the agent')
    expect(monday(store)).toEqual(expect.arrayContaining(['From the phone', 'From the agent']))
  })

  it('undoes, also after a restart', async () => {
    await add('Mistake')
    planner = new PlannerService()
    expect((await call('undo_last')).text).toContain('Put back')
    expect(monday(store)).not.toContain('Mistake')
  })

  it('undo keeps edits made since', async () => {
    await add('Mistake')
    elsewhere(store, todo('mine', 'Typed by hand'))
    await call('undo_last')
    expect(monday(store)).not.toContain('Mistake')
    expect(monday(store)).toContain('Typed by hand')
  })

  it('rolls an old week over before writing', async () => {
    store.doc = { ...store.doc!, week: { ...store.doc!.week, start: '2020-01-06' } }
    await add('This week')
    expect(store.doc!.week.start > '2020-01-06').toBe(true)
    expect(store.doc!.archive.length).toBe(1)
  })

  it('keeps one person’s planner out of another’s', async () => {
    const other = new MemoryStore()
    await add('Mine only')
    await add('Theirs only', other)
    expect((await call('get_items', { where: 'Monday' }, other)).text).not.toContain('Mine only')
    expect(monday(other)).toEqual(['Theirs only'])
    await call('undo_last', {}, other)
    expect(monday(store)).toContain('Mine only')
  })

  it('says when there is no planner', async () => {
    store.doc = null
    expect((await add('x')).text).toContain('No planner found')
  })
})

const env = { SUPABASE_URL: 'https://p.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'k', PUBLIC_URL: 'https://mcp.example/', TZ: 'Europe/London' }
const config = loadConfig(env)!
const good = { sub: 'me', iss: 'https://p.supabase.co/auth/v1', client_id: 'app' }

describe('auth', () => {
  it('needs every setting', () => expect(loadConfig({ ...env, TZ: '' })).toBeNull())

  it('accepts only an OAuth token from this project', async () => {
    const check = (claims: Record<string, unknown> | null) => signedIn('Bearer t', async () => claims, config.supabaseUrl)
    expect(await check(good)).toEqual({ userId: 'me', token: 't' })
    expect(await check({ ...good, sub: undefined })).toBeNull()
    expect(await check({ ...good, iss: 'https://other' })).toBeNull()
    expect(await check({ ...good, client_id: undefined })).toBeNull()
    expect(await check(null)).toBeNull()
    expect(await signedIn(undefined, async () => good, config.supabaseUrl)).toBeNull()
  })

  it('serves MCP over HTTP to signed-in callers only', async () => {
    const app = await NestFactory.create(AppModule.with({ config, planner, readClaims: async (t) => (t === 'ok' ? good : null), storeFor: () => store }), { logger: false })
    await app.listen(0, '127.0.0.1')
    const base = await app.getUrl()
    try {
      const refused = await fetch(`${base}/mcp`, { method: 'POST' })
      expect(refused.status).toBe(401)
      expect(refused.headers.get('www-authenticate')).toContain('https://mcp.example/.well-known/oauth-protected-resource/mcp')
      const meta = (await (await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)).json()) as Record<string, unknown>
      expect(meta.authorization_servers).toEqual(['https://p.supabase.co/auth/v1'])

      const client = new Client({ name: 'test', version: '1' })
      await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: 'Bearer ok' } } }))
      expect((await client.listTools()).tools.length).toBeGreaterThan(60)
      await client.callTool({ name: 'add_items', arguments: { items: [{ text: 'Over HTTP', where: 'Monday' }] } })
      expect(monday(store)).toContain('Over HTTP')
      await client.close()
    } finally {
      await app.close()
    }
  })
})
