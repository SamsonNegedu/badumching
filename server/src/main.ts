import './browser'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { createClient } from '@supabase/supabase-js'
import { AppModule, type Deps } from './app.module'
import { loadConfig } from './config'
import { PlannerService } from './planner.service'
import { SupabasePlannerStore } from './planner.store'

function connect(): Deps | null {
  const config = loadConfig()
  if (!config) return null
  const auth = { persistSession: false, autoRefreshToken: false }
  const anonymous = createClient(config.supabaseUrl, config.publishableKey, { auth })
  return {
    config,
    planner: new PlannerService(),
    storeFor: ({ userId, token }) =>
      new SupabasePlannerStore(
        createClient(config.supabaseUrl, config.publishableKey, { auth, global: { headers: { Authorization: `Bearer ${token}` } } }),
        userId,
      ),
    readClaims: async (token) => (await anonymous.auth.getClaims(token)).data?.claims ?? null,
  }
}

const deps = connect()
const app = await NestFactory.create<NestExpressApplication>(AppModule.with(deps), { logger: ['error', 'warn', 'log'] })
// Pictures pinned to a goal arrive inside the arguments.
app.useBodyParser('json', { limit: '5mb' })
app.enableShutdownHooks()
await app.listen(Number(process.env.PORT ?? 3000), '0.0.0.0')
if (deps) console.log(`MCP endpoint: ${deps.config.publicUrl}/mcp`)
else console.warn('Not configured: set SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, PUBLIC_URL and TZ.')
