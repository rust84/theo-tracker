import { Hono } from 'hono'
import type { Pool } from 'pg'
import { registerAuthRoutes } from './auth'
import type { Config } from './config'
import { registerEventRoutes } from './events'

export function createApp(deps: { db: Pool; config: Config }): Hono {
  const app = new Hono()

  app.get('/healthz', (c) => c.json({ ok: true }))
  registerAuthRoutes(app, deps.config)
  registerEventRoutes(app, deps)

  return app
}
