import { eventBatchSchema } from '@theo/shared'
import type { AppEvent, WireEvent } from '@theo/shared'
import type { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import type { Pool } from 'pg'
import type { Config } from './config'

interface EventRow {
  id: string
  household_id: string
  author: string
  type: AppEvent['type']
  time: Date | string
  logged_at: Date | string
  tombstoned: boolean
  details: AppEvent['details'] | null
  replaces_id: string | null
  seq: string | number
}

function isoDate(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString()
}

function toWireEvent(row: EventRow): WireEvent {
  const event: WireEvent = {
    id: row.id,
    type: row.type,
    time: isoDate(row.time),
    loggedAt: isoDate(row.logged_at),
    tombstoned: row.tombstoned,
    seq: Number(row.seq),
    author: row.author,
    householdId: row.household_id,
  }
  if (row.details !== null && row.details !== undefined) {
    event.details = row.details
  }
  if (row.replaces_id !== null && row.replaces_id !== undefined) {
    event.replacesId = row.replaces_id
  }
  return event
}

function parseCursor(value: string | undefined): number | null {
  if (value === undefined) return 0
  if (value.trim() === '') return null
  const cursor = Number(value)
  return Number.isSafeInteger(cursor) && cursor >= 0 ? cursor : null
}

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
            event.replacesId === undefined ? null : event.replacesId,
          )
          return `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5}, $${offset + 6}, $${offset + 7}, $${offset + 8}, $${offset + 9})`
        })

        await client.query(
          `INSERT INTO events (id, household_id, author, type, time, logged_at, tombstoned, details, replaces_id)
           VALUES ${placeholders.join(', ')}
           ON CONFLICT (id) DO UPDATE SET
             tombstoned = events.tombstoned OR EXCLUDED.tombstoned,
             seq = CASE WHEN EXCLUDED.tombstoned AND NOT events.tombstoned THEN nextval('events_seq_seq') ELSE events.seq END`,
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

  app.get('/api/events', async (c) => {
    const since = parseCursor(c.req.query('since'))
    if (since === null) return c.json({ error: 'Invalid since cursor' }, 400)
    const result = await deps.db.query<EventRow>(
      `SELECT id, household_id, author, type, time, logged_at, tombstoned, details, replaces_id, seq
       FROM events
       WHERE household_id = $1 AND seq > $2
       ORDER BY seq`,
      [deps.config.householdId, since],
    )
    const events = result.rows.map(toWireEvent)
    const cursor = events.length > 0 ? events[events.length - 1].seq : since
    return c.json({ events, cursor })
  })

  app.get('/api/events/stream', (c) => {
    const since = parseCursor(c.req.header('Last-Event-ID') ?? c.req.query('since'))
    if (since === null) return c.json({ error: 'Invalid since cursor' }, 400)

    return streamSSE(c, async (stream) => {
      let cursor = since
      let interval: ReturnType<typeof setInterval> | undefined
      let stopped = false
      let ticking = false
      let resolveClosed!: () => void
      const closed = new Promise<void>((resolve) => {
        resolveClosed = resolve
      })

      function stop(): void {
        if (stopped) return
        stopped = true
        if (interval !== undefined) clearInterval(interval)
        c.req.raw.signal.removeEventListener('abort', onRequestAbort)
        resolveClosed()
      }

      function onRequestAbort(): void {
        stop()
      }

      const tick = async (): Promise<void> => {
        if (stopped || ticking) return
        ticking = true
        try {
          const result = await deps.db.query<EventRow>(
            `SELECT id, household_id, author, type, time, logged_at, tombstoned, details, replaces_id, seq
             FROM events
             WHERE household_id = $1 AND seq > $2
             ORDER BY seq`,
            [deps.config.householdId, cursor],
          )
          if (stopped) return

          const events = result.rows.map(toWireEvent)
          if (events.length === 0) {
            await stream.write(': ping\n\n')
            return
          }

          const nextCursor = events[events.length - 1].seq
          await stream.writeSSE({
            data: JSON.stringify({ events, cursor: nextCursor }),
            id: String(nextCursor),
          })
          cursor = nextCursor
        } catch (error) {
          if (!stopped) {
            console.error('Event stream poll failed', error)
            stop()
          }
        } finally {
          ticking = false
        }
      }

      stream.onAbort(stop)
      interval = setInterval(() => {
        void tick()
      }, deps.config.sseTickMs)
      if (c.req.raw.signal.aborted) {
        stop()
      } else {
        c.req.raw.signal.addEventListener('abort', onRequestAbort, { once: true })
      }

      await closed
    })
  })
}
