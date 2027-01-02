import { createHmac, randomUUID } from 'node:crypto'
import type { AppEvent, WireEvent } from '@theo/shared'
import { Pool } from 'pg'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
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
  sseTickMs: 2000,
  authBypassSubjects: [],
}

let admin: Pool | undefined
let db: Pool | undefined
let app: ReturnType<typeof createApp> | undefined
let databaseName = ''
let databaseCreated = false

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

function postBatch(body: unknown, sub = 'alice') {
  return app!.request('/api/events/batch', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: `theo_session=${makeSessionCookie(sub)}`,
    },
    body: JSON.stringify(body),
  })
}

function postBatchWithoutAuth(body: unknown) {
  return app!.request('/api/events/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

interface SavedResponse {
  saved: { id: string; seq: number }[]
}

async function pushEvents(events: AppEvent[], sub = 'alice'): Promise<SavedResponse['saved']> {
  const response = await postBatch({ events }, sub)
  expect(response.status).toBe(200)
  const body = (await response.json()) as SavedResponse
  return body.saved
}

function getEvents(since: number, sub = 'bob') {
  return app!.request(`/api/events?since=${since}`, {
    headers: { Cookie: `theo_session=${makeSessionCookie(sub)}` },
  })
}

it('saves a batch and returns per-event seqs', async () => {
  const first = makeEvent()
  const second = makeToiletEvent()

  const response = await postBatch({ events: [first, second] })

  expect(response.status).toBe(200)
  const body = (await response.json()) as SavedResponse
  expect(body.saved).toHaveLength(2)
  expect(body.saved.map(({ id }) => id).sort()).toEqual([first.id, second.id].sort())
  expect(body.saved.every(({ seq }) => typeof seq === 'number')).toBe(true)
  const seqs = body.saved.map(({ seq }) => seq)
  expect(new Set(seqs).size).toBe(2)
  expect(Math.min(...seqs)).toBeLessThan(Math.max(...seqs))

  const stored = await db!.query('SELECT id FROM events')
  expect(stored.rows).toHaveLength(2)
  const household = await db!.query('SELECT members FROM households WHERE id = $1', [config.householdId])
  expect(household.rows[0].members).toEqual(config.householdSubjects)
})

it('is idempotent: re-posting the same batch returns the same seqs and adds no rows', async () => {
  const events = [makeEvent(), makeToiletEvent()]

  const firstResponse = await postBatch({ events })
  const secondResponse = await postBatch({ events })

  expect(firstResponse.status).toBe(200)
  expect(secondResponse.status).toBe(200)
  const firstBody = (await firstResponse.json()) as SavedResponse
  const secondBody = (await secondResponse.json()) as SavedResponse
  expect(secondBody).toEqual(firstBody)
  const stored = await db!.query<{ count: number }>('SELECT count(*)::int AS count FROM events')
  expect(stored.rows[0].count).toBe(2)
})

it('persists replaces_id and preserves it on tombstone retries', async () => {
  const original = makeEvent()
  const correction = makeEvent({ replacesId: original.id })
  await pushEvents([original, correction])

  const retryReplacesId = randomUUID()
  await pushEvents([{ ...correction, replacesId: retryReplacesId, tombstoned: true }])

  const stored = await db!.query<{ replaces_id: string | null }>(
    'SELECT replaces_id FROM events WHERE id = $1',
    [correction.id],
  )
  expect(stored.rows).toEqual([{ replaces_id: original.id }])
})

it('pushing a tombstoned copy of a known id flips the stored row to tombstoned, one-way', async () => {
  const original = makeToiletEvent()
  const [live] = await pushEvents([original])
  const [liveRetry] = await pushEvents([original])
  expect(liveRetry.seq).toBe(live.seq)

  let stored = await db!.query<{ tombstoned: boolean }>(
    'SELECT tombstoned FROM events WHERE id = $1',
    [original.id],
  )
  expect(stored.rows[0].tombstoned).toBe(false)

  const [tombstone] = await pushEvents([{ ...original, tombstoned: true }])
  expect(tombstone.seq).toBeGreaterThan(live.seq)
  stored = await db!.query<{ tombstoned: boolean }>(
    'SELECT tombstoned FROM events WHERE id = $1',
    [original.id],
  )
  expect(stored.rows[0].tombstoned).toBe(true)

  const [tombstoneRetry] = await pushEvents([{ ...original, tombstoned: true }])
  expect(tombstoneRetry.seq).toBe(tombstone.seq)
  const [liveAfterTombstone] = await pushEvents([original])
  expect(liveAfterTombstone.seq).toBe(tombstone.seq)
  stored = await db!.query<{ tombstoned: boolean }>(
    'SELECT tombstoned FROM events WHERE id = $1',
    [original.id],
  )
  expect(stored.rows[0].tombstoned).toBe(true)
})

it('delivers a first tombstone flip to a caught-up cursor and keeps retries idempotent', async () => {
  const original = makeToiletEvent()
  const [live] = await pushEvents([original])

  const initialPull = await getEvents(live.seq)
  expect(initialPull.status).toBe(200)
  expect(await initialPull.json()).toEqual({ events: [], cursor: live.seq })

  const [tombstone] = await pushEvents([{ ...original, tombstoned: true }])
  expect(tombstone.seq).toBeGreaterThan(live.seq)

  const flippedPull = await getEvents(live.seq)
  expect(flippedPull.status).toBe(200)
  const flippedBody = (await flippedPull.json()) as { events: WireEvent[]; cursor: number }
  expect(flippedBody.events).toHaveLength(1)
  expect(flippedBody.events[0]).toMatchObject({
    id: original.id,
    seq: tombstone.seq,
    tombstoned: true,
  })
  expect(flippedBody.cursor).toBe(tombstone.seq)

  const [tombstoneRetry] = await pushEvents([{ ...original, tombstoned: true }])
  expect(tombstoneRetry.seq).toBe(tombstone.seq)
  const retryPull = await getEvents(tombstone.seq)
  expect(retryPull.status).toBe(200)
  expect(await retryPull.json()).toEqual({ events: [], cursor: tombstone.seq })
})

it('rejects an invalid event with 400', async () => {
  const invalid = {
    ...makeToiletEvent(),
    details: { kind: 'poo', place: 'garden' },
  }

  const response = await postBatch({ events: [invalid] })

  expect(response.status).toBe(400)
  const body = (await response.json()) as { error?: string }
  expect(body.error).toContain('place')
})

it('rejects malformed JSON with 400 before database work', async () => {
  const connect = vi.spyOn(db!, 'connect')

  try {
    const response = await app!.request('/api/events/batch', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `theo_session=${makeSessionCookie('alice')}`,
      },
      body: '{not json',
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Invalid JSON body' })
    expect(connect).not.toHaveBeenCalled()
  } finally {
    connect.mockRestore()
  }
})

it('accepts an empty batch', async () => {
  const response = await postBatch({ events: [] })

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ saved: [] })
})

it('requires auth', async () => {
  const response = await postBatchWithoutAuth({ events: [makeEvent()] })

  expect(response.status).toBe(401)
})

it('stamps author from the session subject', async () => {
  const event = makeEvent()

  const response = await postBatch({ events: [event] }, 'bob')

  expect(response.status).toBe(200)
  const stored = await db!.query<{ author: string; household_id: string }>(
    'SELECT author, household_id FROM events WHERE id = $1',
    [event.id],
  )
  expect(stored.rows).toEqual([{ author: 'bob', household_id: config.householdId }])
})

it('rejects a wake event carrying details', async () => {
  const event = makeEvent({ type: 'wake', details: { amount: '1' } })

  const response = await postBatch({ events: [event] })

  expect(response.status).toBe(400)
})

it('saves a sleep event and rejects one with details', async () => {
  const sleep = makeEvent({ type: 'sleep' })
  const saved = await pushEvents([sleep])
  expect(saved.map(({ id }) => id)).toEqual([sleep.id])
  const stored = await db!.query<{ type: string }>('SELECT type FROM events WHERE id = $1', [sleep.id])
  expect(stored.rows[0]?.type).toBe('sleep')

  const rejected = await postBatch({
    events: [makeEvent({ type: 'sleep', details: { kind: 'poo', place: 'outside' } })],
  })
  expect(rejected.status).toBe(400)
})

it('rejects a toilet event without details', async () => {
  const event = makeEvent({ type: 'toilet' })

  const response = await postBatch({ events: [event] })

  expect(response.status).toBe(400)
})
