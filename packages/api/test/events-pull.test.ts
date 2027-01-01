import { createHmac, randomUUID } from 'node:crypto'
import type { AppEvent, WireEvent } from '@theo/shared'
import { Pool } from 'pg'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { createApp } from '../src/app'
import type { Config } from '../src/config'
import { runMigrations } from '../src/migrate'

const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60
const databaseUrl = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:54329/postgres'
const config: Config = {
  port: 8787,
  databaseUrl,
  sessionSecret: 'test-secret',
  householdId: 'theo',
  householdSubjects: ['alice', 'bob'],
  oidcIssuer: 'http://127.0.0.1',
  oidcClientId: 'theo-client',
  oidcClientSecret: 'client-secret',
  baseUrl: 'https://theo.example.test',
  sseTickMs: 50,
  authBypassSubjects: [],
}

let admin: Pool | undefined
let db: Pool | undefined
let app: ReturnType<typeof createApp> | undefined
let databaseName = ''
let databaseCreated = false
const readers: ReadableStreamDefaultReader<Uint8Array>[] = []

beforeEach(async () => {
  admin = new Pool({ connectionString: databaseUrl })
  databaseName = `theo_events_${randomUUID().replaceAll('-', '')}`
  await admin.query(`CREATE DATABASE "${databaseName}"`)
  databaseCreated = true

  const url = new URL(databaseUrl)
  url.pathname = `/${databaseName}`
  db = new Pool({ connectionString: url.toString() })
  await runMigrations(db)
  app = createApp({ db, config: { ...config, databaseUrl: url.toString() } })
})

afterEach(async () => {
  for (const reader of readers.splice(0)) {
    try {
      await reader.cancel()
    } catch {
      // The stream may already have been closed by the test.
    }
  }

  try {
    await db?.end()
  } finally {
    try {
      if (admin && databaseCreated) {
        await admin.query(`DROP DATABASE IF EXISTS "${databaseName}"`)
      }
    } finally {
      await admin?.end()
      databaseCreated = false
    }
  }
})

function makeSessionCookie(sub: string, secret = config.sessionSecret): string {
  const payload = `${sub}.${Date.now() + SESSION_MAX_AGE_SECONDS * 1000}`
  const encodedPayload = Buffer.from(payload).toString('base64url')
  const signature = createHmac('sha256', secret).update(payload).digest('base64url')
  return `${encodedPayload}.${signature}`
}

function makeEvent(overrides: Partial<AppEvent> = {}): AppEvent {
  return {
    id: randomUUID(),
    type: 'feed',
    time: '2026-12-29T08:00:00.000Z',
    loggedAt: '2026-12-29T08:00:00.000Z',
    tombstoned: false,
    ...overrides,
  }
}

function makeToiletEvent(overrides: Partial<AppEvent> = {}): AppEvent {
  return makeEvent({
    type: 'toilet',
    details: { kind: 'pee', place: 'outside' },
    ...overrides,
  })
}

function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { Cookie: `theo_session=${makeSessionCookie('alice')}`, ...extra }
}

function postBatch(body: unknown) {
  return app!.request('/api/events/batch', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(),
    },
    body: JSON.stringify(body),
  })
}

interface SavedResponse {
  saved: { id: string; seq: number }[]
}

async function pushEvents(events: AppEvent[]): Promise<SavedResponse['saved']> {
  const response = await postBatch({ events })
  expect(response.status).toBe(200)
  const body = (await response.json()) as SavedResponse
  return body.saved
}

function getEvents(since: number | string) {
  return app!.request(`/api/events?since=${since}`, { headers: authHeaders() })
}

async function openEventStream(
  path: string,
  headers: Record<string, string> = {},
): Promise<ReadableStreamDefaultReader<Uint8Array>> {
  const response = await app!.request(path, { headers: authHeaders(headers) })
  expect(response.status).toBe(200)
  if (response.body === null) throw new Error('Expected an SSE response body')
  const reader = response.body.getReader()
  readers.push(reader)
  return reader
}

class SseReader {
  private buffer = ''
  private readonly decoder = new TextDecoder()

  constructor(private readonly reader: ReadableStreamDefaultReader<Uint8Array>) {}

  async readFrame(timeoutMs = 1000): Promise<string> {
    let timeout: ReturnType<typeof setTimeout> | undefined
    try {
      while (!this.buffer.includes('\n\n')) {
        const result = await Promise.race([
          this.reader.read(),
          new Promise<never>((_, reject) => {
            timeout = setTimeout(() => reject(new Error('Timed out waiting for an SSE frame')), timeoutMs)
          }),
        ])
        if (timeout !== undefined) {
          clearTimeout(timeout)
          timeout = undefined
        }
        if (result.done) throw new Error('SSE stream closed before a frame arrived')
        this.buffer += this.decoder.decode(result.value, { stream: true })
      }

      const frameEnd = this.buffer.indexOf('\n\n') + 2
      const frame = this.buffer.slice(0, frameEnd)
      this.buffer = this.buffer.slice(frameEnd)
      return frame
    } finally {
      if (timeout !== undefined) clearTimeout(timeout)
    }
  }
}

async function readDataFrame(reader: SseReader): Promise<{ events: WireEvent[]; cursor: number }> {
  const deadline = Date.now() + 1000
  while (true) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) throw new Error('Timed out waiting for an SSE data frame')
    const frame = await reader.readFrame(remaining)
    const dataLine = frame.split('\n').find((line) => line.startsWith('data:'))
    if (dataLine !== undefined) {
      return JSON.parse(dataLine.slice(5).trimStart()) as { events: WireEvent[]; cursor: number }
    }
  }
}

it('returns only rows with seq > since, ordered by seq', async () => {
  const events = [makeEvent(), makeToiletEvent(), makeEvent({ type: 'wake' })]
  const saved = await pushEvents(events)
  const seqById = new Map(saved.map(({ id, seq }) => [id, seq]))

  const response = await getEvents(seqById.get(events[0].id)!)

  expect(response.status).toBe(200)
  const body = (await response.json()) as { events: WireEvent[]; cursor: number }
  expect(body.events.map(({ id }) => id)).toEqual([events[1].id, events[2].id])
  expect(body.events.map(({ seq }) => seq)).toEqual([
    seqById.get(events[1].id),
    seqById.get(events[2].id),
  ])
  expect(body.cursor).toBe(seqById.get(events[2].id))
})

it('includes tombstoned events in pulls and parses their details', async () => {
  const original = makeToiletEvent()
  const [saved] = await pushEvents([original])
  const [tombstone] = await pushEvents([{ ...original, tombstoned: true }])
  expect(tombstone.seq).toBeGreaterThan(saved.seq)

  const response = await getEvents(0)

  expect(response.status).toBe(200)
  const body = (await response.json()) as { events: WireEvent[]; cursor: number }
  expect(body.events).toHaveLength(1)
  expect(body.events[0]).toMatchObject({
    id: original.id,
    seq: tombstone.seq,
    tombstoned: true,
    details: { kind: 'pee', place: 'outside' },
    author: 'alice',
    householdId: config.householdId,
  })
  expect(typeof body.events[0].seq).toBe('number')
})

it('returns replacesId for correction links and omits it when no link is stored', async () => {
  const original = makeEvent()
  const correction = makeEvent({ replacesId: original.id })
  const unlinked = makeEvent()
  await pushEvents([correction, unlinked])

  const response = await getEvents(0)

  expect(response.status).toBe(200)
  const body = (await response.json()) as { events: WireEvent[]; cursor: number }
  const eventsById = new Map(body.events.map((event) => [event.id, event]))
  expect(eventsById.get(correction.id)?.replacesId).toBe(original.id)
  expect(eventsById.get(unlinked.id)).not.toHaveProperty('replacesId')
})

it('empty range returns cursor == since and no events', async () => {
  const [saved] = await pushEvents([makeEvent()])

  const response = await getEvents(saved.seq)

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ events: [], cursor: saved.seq })
})

it('honours the Last-Event-ID header over the query param', async () => {
  const events = [makeEvent(), makeToiletEvent(), makeEvent({ type: 'wake' })]
  const saved = await pushEvents(events)
  const seqById = new Map(saved.map(({ id, seq }) => [id, seq]))
  const reader = new SseReader(
    await openEventStream('/api/events/stream?since=0', {
      'Last-Event-ID': String(seqById.get(events[1].id)),
    }),
  )

  const message = await readDataFrame(reader)

  expect(message.events.map(({ id }) => id)).toEqual([events[2].id])
  expect(message.cursor).toBe(seqById.get(events[2].id))
})

it('emits a ping comment on idle ticks', async () => {
  const reader = new SseReader(await openEventStream('/api/events/stream?since=0'))

  const frame = await reader.readFrame()

  expect(frame).toContain(': ping')
})

it('SSE delivers new events within one tick', async () => {
  const reader = new SseReader(await openEventStream('/api/events/stream?since=0'))
  const event = makeToiletEvent()
  const [saved] = await pushEvents([event])

  const message = await readDataFrame(reader)

  expect(message.events.map(({ id }) => id)).toEqual([event.id])
  expect(message.events[0]).toMatchObject({
    seq: saved.seq,
    details: { kind: 'pee', place: 'outside' },
  })
  expect(message.cursor).toBe(saved.seq)
})

it('rejects an invalid pull cursor', async () => {
  const response = await getEvents('not-a-number')

  expect(response.status).toBe(400)
})

it('rejects an invalid Last-Event-ID cursor', async () => {
  const response = await app!.request('/api/events/stream?since=0', {
    headers: authHeaders({ 'Last-Event-ID': 'not-a-number' }),
  })

  try {
    expect(response.status).toBe(400)
  } finally {
    await response.body?.cancel()
  }
})
