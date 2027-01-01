import type { AppEvent, WireEvent } from '@theo/shared'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  addPendingEvent,
  db,
  getCursor,
  pendingEvents,
  upsertPulled,
} from '../src/db'

const wakeId = '20000000-0000-4000-8000-000000000001'
const peeId = '20000000-0000-4000-8000-000000000002'
const cursorId = '20000000-0000-4000-8000-000000000003'

function makeAppEvent(overrides: Partial<AppEvent> = {}): AppEvent {
  return {
    id: wakeId,
    type: 'wake',
    time: '2026-12-29T06:50:00.000Z',
    loggedAt: '2026-12-29T06:50:00.000Z',
    tombstoned: false,
    ...overrides,
  }
}

function makeWireEvent(overrides: Partial<WireEvent> = {}): WireEvent {
  return {
    ...makeAppEvent(),
    seq: 1,
    author: 'alice',
    householdId: 'theo',
    ...overrides,
  }
}

const server = setupServer()

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' })
})

afterAll(() => {
  server.close()
})

beforeEach(async () => {
  await db.open()
  await db.events.clear()
  await db.meta.clear()

  // Node's fetch requires an absolute URL. Resolve the app's same-origin
  // relative URLs before handing them to msw's intercepted fetch.
  const interceptedFetch = globalThis.fetch
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const resolved =
      typeof input === 'string' && input.startsWith('/')
        ? new URL(input, 'http://localhost')
        : input
    return interceptedFetch(resolved, init)
  })
})

afterEach(() => {
  server.resetHandlers()
  vi.unstubAllGlobals()
  db.close()
})

function mockEmptyPull(cursor = 0): void {
  server.use(
    http.get('http://localhost/api/events', () =>
      HttpResponse.json({ events: [], cursor }),
    ),
  )
}

function stubBrowser(): {
  windowTarget: EventTarget
  documentTarget: EventTarget & { visibilityState: string }
} {
  const windowTarget = new EventTarget()
  vi.stubGlobal('window', windowTarget)

  const documentTarget = new EventTarget() as EventTarget & { visibilityState: string }
  documentTarget.visibilityState = 'visible'
  vi.stubGlobal('document', documentTarget)

  MockEventSource.instances = []
  vi.stubGlobal('EventSource', MockEventSource)

  return { windowTarget, documentTarget }
}

class MockEventSource {
  static instances: MockEventSource[] = []

  readonly url: string
  onmessage: ((event: MessageEvent<string>) => void) | null = null
  closed = false

  constructor(url: string) {
    this.url = url
    MockEventSource.instances.push(this)
  }

  close(): void {
    this.closed = true
  }

  emit(payload: unknown): void {
    this.onmessage?.({ data: JSON.stringify(payload) } as MessageEvent<string>)
  }
}

describe('sync engine', () => {
  it('pushes pending events in loggedAt order', async () => {
    const wake = makeAppEvent()
    const pee = makeAppEvent({
      id: peeId,
      type: 'toilet',
      time: '2026-12-29T07:10:00.000Z',
      loggedAt: '2026-12-29T07:10:00.000Z',
      details: { kind: 'pee', place: 'outside' },
    })
    // Insert out of order so the assertion proves the repository sort is used.
    await addPendingEvent(pee)
    await addPendingEvent(wake)

    let pushed: AppEvent[] = []
    server.use(
      http.post('http://localhost/api/events/batch', async ({ request }) => {
        const body = (await request.json()) as { events: AppEvent[] }
        pushed = body.events
        return HttpResponse.json({
          saved: body.events.map((event, index) => ({ id: event.id, seq: index + 1 })),
        })
      }),
    )
    mockEmptyPull()

    const { sync } = await import('../src/sync')
    await sync()

    expect(pushed.map((event) => event.id)).toEqual([wake.id, pee.id])
    expect(pushed).toEqual([wake, pee])
  })

  it('marks pushed events synced with their server seqs', async () => {
    const wake = makeAppEvent()
    const pee = makeAppEvent({
      id: peeId,
      type: 'toilet',
      time: '2026-12-29T07:10:00.000Z',
      loggedAt: '2026-12-29T07:10:00.000Z',
      details: { kind: 'pee', place: 'outside' },
    })
    await addPendingEvent(wake)
    await addPendingEvent(pee)

    server.use(
      http.post('http://localhost/api/events/batch', async ({ request }) => {
        const body = (await request.json()) as { events: AppEvent[] }
        return HttpResponse.json({
          saved: body.events.map((event) => ({
            id: event.id,
            seq: event.id === wake.id ? 41 : 42,
          })),
        })
      }),
    )
    mockEmptyPull()

    const { sync } = await import('../src/sync')
    await sync()

    expect(await db.events.get(wake.id)).toMatchObject({ seq: 41, syncState: 'synced' })
    expect(await db.events.get(pee.id)).toMatchObject({ seq: 42, syncState: 'synced' })
    expect(await pendingEvents()).toHaveLength(0)
  })

  it('stores the author from an equal-seq pull after a push', async () => {
    const wake = makeAppEvent()
    await addPendingEvent(wake)
    const pulled = makeWireEvent({ seq: 12, author: 'alice' })

    server.use(
      http.post('http://localhost/api/events/batch', () =>
        HttpResponse.json({ saved: [{ id: wake.id, seq: 12 }] }),
      ),
      http.get('http://localhost/api/events', () =>
        HttpResponse.json({ events: [pulled], cursor: 12 }),
      ),
    )

    const { sync } = await import('../src/sync')
    await sync()

    expect(await db.events.get(wake.id)).toMatchObject({
      seq: 12,
      author: 'alice',
      syncState: 'synced',
    })
  })

  it('pushes a pending replacement with its correction link and without server-only fields', async () => {
    const replacement = makeWireEvent({
      id: wakeId,
      replacesId: peeId,
      seq: 12,
      author: 'alice',
    })
    await addPendingEvent(replacement)

    let pushed: AppEvent[] = []
    server.use(
      http.post('http://localhost/api/events/batch', async ({ request }) => {
        const body = (await request.json()) as { events: AppEvent[] }
        pushed = body.events
        return HttpResponse.json({
          saved: body.events.map((event) => ({ id: event.id, seq: 12 })),
        })
      }),
    )
    mockEmptyPull()

    const { sync } = await import('../src/sync')
    await sync()

    expect(pushed).toHaveLength(1)
    expect(pushed[0]).toMatchObject({ id: wakeId, replacesId: peeId })
    expect(pushed[0]).not.toHaveProperty('seq')
    expect(pushed[0]).not.toHaveProperty('author')
    expect(pushed[0]).not.toHaveProperty('householdId')
  })

  it('does not mark a row synced when only its correction link changes during a push', async () => {
    const original = makeAppEvent({ id: cursorId, replacesId: wakeId })
    await addPendingEvent(original)

    server.use(
      http.post('http://localhost/api/events/batch', async () => {
        await addPendingEvent({ ...original, replacesId: peeId })
        return HttpResponse.json({ saved: [{ id: original.id, seq: 12 }] })
      }),
    )
    mockEmptyPull()

    const { sync } = await import('../src/sync')
    await sync()

    expect(await db.events.get(original.id)).toMatchObject({
      replacesId: peeId,
      syncState: 'pending',
    })
    expect(await pendingEvents()).toHaveLength(1)
  })

  it('pulls since the cursor and upserts results', async () => {
    await upsertPulled([makeWireEvent({ id: cursorId, seq: 4 })])
    const tombstone = makeWireEvent({ seq: 8, tombstoned: true })
    let since: string | null = null

    server.use(
      http.get('http://localhost/api/events', ({ request }) => {
        since = new URL(request.url).searchParams.get('since')
        return HttpResponse.json({ events: [tombstone], cursor: 8 })
      }),
    )

    const { sync } = await import('../src/sync')
    await sync()

    expect(since).toBe('4')
    expect(await db.events.get(wakeId)).toMatchObject({
      tombstoned: true,
      seq: 8,
      syncState: 'synced',
    })
    expect(await getCursor()).toBe(8)
  })

  it('a push failure leaves events pending', async () => {
    const wake = makeAppEvent()
    const pee = makeAppEvent({
      id: peeId,
      type: 'toilet',
      time: '2026-12-29T07:10:00.000Z',
      loggedAt: '2026-12-29T07:10:00.000Z',
      details: { kind: 'pee', place: 'outside' },
    })
    await addPendingEvent(wake)
    await addPendingEvent(pee)
    server.use(
      http.post('http://localhost/api/events/batch', () =>
        HttpResponse.json({ error: 'unavailable' }, { status: 500 }),
      ),
    )

    const { sync } = await import('../src/sync')
    await expect(sync()).rejects.toThrow()

    expect((await pendingEvents()).map((event) => event.id).sort()).toEqual(
      [wake.id, pee.id].sort(),
    )
  })

  it('startLiveUpdates syncs once immediately on start', async () => {
    stubBrowser()
    let pulls = 0
    server.use(
      http.get('http://localhost/api/events', () => {
        pulls += 1
        return HttpResponse.json({ events: [], cursor: 0 })
      }),
    )

    const { startLiveUpdates } = await import('../src/sync')
    const stop = startLiveUpdates()

    await vi.waitFor(() => expect(pulls).toBe(1))
    await vi.waitFor(() => expect(MockEventSource.instances).toHaveLength(1))
    expect(pulls).toBe(1)
    stop()
  })

  it('startLiveUpdates re-syncs on visibilitychange', async () => {
    const { documentTarget } = stubBrowser()
    let pulls = 0
    server.use(
      http.get('http://localhost/api/events', () => {
        pulls += 1
        return HttpResponse.json({ events: [], cursor: 0 })
      }),
    )

    const { startLiveUpdates } = await import('../src/sync')
    const stop = startLiveUpdates()
    await vi.waitFor(() => expect(pulls).toBe(1))

    documentTarget.dispatchEvent(new Event('visibilitychange'))

    await vi.waitFor(() => expect(pulls).toBe(2))
    stop()
  })

  it('leaves a row changed during its push pending', async () => {
    const original = makeAppEvent()
    await addPendingEvent(original)

    server.use(
      http.post('http://localhost/api/events/batch', async () => {
        // The user deletes the event while its push is in flight.
        await addPendingEvent({ ...original, tombstoned: true })
        return HttpResponse.json({ saved: [{ id: original.id, seq: 12 }] })
      }),
    )
    mockEmptyPull()

    const { sync } = await import('../src/sync')
    await sync()

    expect(await db.events.get(original.id)).toMatchObject({
      tombstoned: true,
      syncState: 'pending',
    })
    expect(await pendingEvents()).toHaveLength(1)
  })
})

describe('API client', () => {
  it('redirects to login when the API returns 401', async () => {
    const assign = vi.fn()
    vi.stubGlobal('window', { location: { assign } })
    server.use(
      http.post('http://localhost/api/events/batch', () =>
        HttpResponse.json({ error: 'unauthorised' }, { status: 401 }),
      ),
    )

    const { postBatch } = await import('../src/api')
    await expect(postBatch([makeAppEvent()])).rejects.toThrow()

    expect(assign).toHaveBeenCalledWith('/auth/login')
  })

  it('openStream builds the stream URL and wires events to the callback', async () => {
    MockEventSource.instances = []
    vi.stubGlobal('EventSource', MockEventSource)
    const wire = makeWireEvent({ seq: 9 })
    const onEvents = vi.fn()

    const { openStream } = await import('../src/api')
    const close = openStream(7, onEvents)
    const source = MockEventSource.instances[0]

    expect(source.url).toBe('/api/events/stream?since=7')
    source.emit({ events: [wire], cursor: 9 })
    expect(onEvents).toHaveBeenCalledWith([wire])

    close()
    expect(source.closed).toBe(true)
  })
})
