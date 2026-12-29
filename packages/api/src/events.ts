import { eventBatchSchema } from '@theo/shared'
import type { Hono } from 'hono'
import type { Pool } from 'pg'
import type { Config } from './config'

export function registerEventRoutes(app: Hono, deps: { db: Pool; config: Config }): void {
  app.post('/api/events/batch', async (c) => {
    let body: unknown
    try {
      body = await c.req.json()
    } catch {
      return c.json({ error: 'Invalid JSON body' }, 400)
    }

    const parsed = eventBatchSchema.safeParse(body)
    if (!parsed.success) {
      return c.json({ error: parsed.error.message }, 400)
    }

    const author = c.get('sub') as string
    const events = parsed.data.events
    const client = await deps.db.connect()

    try {
      await client.query('BEGIN')
      await client.query(
        'INSERT INTO households (id, members) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [deps.config.householdId, deps.config.householdSubjects],
      )

      if (events.length > 0) {
        const values: unknown[] = []
        const placeholders = events.map((event) => {
          const offset = values.length
          values.push(
            event.id,
            deps.config.householdId,
            author,
            event.type,
            event.time,
            event.loggedAt,
            event.tombstoned,
            event.details === undefined ? null : JSON.stringify(event.details),
          )
          return `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5}, $${offset + 6}, $${offset + 7}, $${offset + 8})`
        })

        await client.query(
          `INSERT INTO events (id, household_id, author, type, time, logged_at, tombstoned, details)
           VALUES ${placeholders.join(', ')}
           ON CONFLICT (id) DO UPDATE SET tombstoned = events.tombstoned OR EXCLUDED.tombstoned`,
          values,
        )
      }

      const result = await client.query<{ id: string; seq: string | number }>(
        'SELECT id, seq FROM events WHERE id = ANY($1) ORDER BY seq',
        [events.map((event) => event.id)],
      )
      await client.query('COMMIT')

      return c.json({
        saved: result.rows.map(({ id, seq }) => ({ id, seq: Number(seq) })),
      })
    } catch (error) {
      console.error('Batch event push failed', error)
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  })
}
