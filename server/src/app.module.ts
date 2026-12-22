import 'reflect-metadata'
import { All, Controller, Get, Inject, Module, Req, Res, type DynamicModule } from '@nestjs/common'
import type { Request, Response } from 'express'
import { signedIn, type Caller, type ReadClaims } from './auth'
import type { Config } from './config'
import { handleMcp } from './mcp'
import { PlannerService } from './planner.service'
import type { PlannerStore } from './planner.store'

export interface Deps {
  config: Config
  planner: PlannerService
  readClaims: ReadClaims
  storeFor: (caller: Caller) => PlannerStore
}

const DEPS = Symbol('deps')

@Controller()
class McpController {
  constructor(@Inject(DEPS) private readonly deps: Deps | null) {}

  @Get('health')
  health() {
    return { ok: true, configured: this.deps !== null }
  }

  /** Tells a client which authorization server signs people in (RFC 9728). */
  @Get(['.well-known/oauth-protected-resource', '.well-known/oauth-protected-resource/mcp'])
  metadata(@Res() res: Response) {
    if (!this.deps) return void res.status(503).json({ error: 'not configured' })
    const { publicUrl, supabaseUrl } = this.deps.config
    res.json({ resource: `${publicUrl}/mcp`, authorization_servers: [`${supabaseUrl}/auth/v1`], bearer_methods_supported: ['header'] })
  }

  @All('mcp')
  async mcp(@Req() req: Request, @Res() res: Response) {
    if (!this.deps) return void res.status(503).json({ error: 'The server is not configured yet.' })
    const { config, planner, readClaims, storeFor } = this.deps
    const caller = await signedIn(req.headers.authorization, readClaims, config.supabaseUrl)
    if (!caller) {
      res.setHeader('WWW-Authenticate', `Bearer resource_metadata="${config.publicUrl}/.well-known/oauth-protected-resource/mcp"`)
      return void res.status(401).json({ error: 'Sign in required.' })
    }
    if (req.method !== 'POST') return void res.status(405).setHeader('Allow', 'POST').end()
    await handleMcp(planner, storeFor(caller), req, res, req.body)
  }
}

@Module({})
export class AppModule {
  static with(deps: Deps | null): DynamicModule {
    return { module: AppModule, controllers: [McpController], providers: [{ provide: DEPS, useValue: deps }] }
  }
}
