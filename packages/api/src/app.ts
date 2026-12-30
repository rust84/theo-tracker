import { Hono } from 'hono'
import type { Pool } from 'pg'
import { registerAuthRoutes } from './auth'
import type { Config } from './config'
import { registerEventRoutes } from './events'

export function createApp(deps: { db: Pool; config: Config }): Hono {
  const app = new Hono()

  // One access-style line per request; probes are skipped so they don't drown
  // the log. The subject is present only after the auth middleware has run.
  app.use('*', async (c, next) => {
    if (c.req.path === '/healthz') return next()
    const started = performance.now()
    await next()
    const elapsed = Math.round(performance.now() - started)
    const sub = c.get('sub')
    console.log(
      `${c.req.method} ${c.req.path} ${c.res.status} ${elapsed}ms${sub ? ` sub=${sub}` : ''}`,
    )
  })

  app.get('/healthz', (c) => c.json({ ok: true }))
  registerAuthRoutes(app, deps.config)
  registerEventRoutes(app, deps)

  return app
}
