import { Hono } from 'hono'
import type { Pool } from 'pg'
import type { Config } from './config'

export function createApp(_deps: { db: Pool; config: Config }): Hono {
  const app = new Hono()

  app.get('/healthz', (c) => c.json({ ok: true }))

  return app
}
