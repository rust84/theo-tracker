import type { AppEvent, WireEvent } from '@theo/shared'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  addPendingEvent,
  allEvents,
  db,
  getCursor,
  markSynced,
  pendingEvents,
  upsertPulled,
} from '../src/db'

const wakeId = '10000000-0000-4000-8000-000000000001'
const peeId = '10000000-0000-4000-8000-000000000002'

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

describe('event repository', () => {
  beforeEach(async () => {
    await db.open()
    await db.events.clear()
    await db.meta.clear()
  })

  afterEach(() => {
    db.close()
  })

  it('addPendingEvent stores an event with syncState pending', async () => {
    const event = makeAppEvent()

    await addPendingEvent(event)

    const stored = await db.events.get(event.id)
    expect(stored).toMatchObject({ ...event, syncState: 'pending' })
    expect(stored?.seq).toBeUndefined()
    expect(stored?.author).toBeUndefined()
  })

  it('markSynced stores per-event seqs and flips syncState to synced', async () => {
    const wake = makeAppEvent()
    const pee = makeAppEvent({
      id: peeId,
      type: 'toilet',
      details: { kind: 'pee', place: 'outside' },
    })
    await addPendingEvent(wake)
    await addPendingEvent(pee)

    await markSynced([wake.id, pee.id], { [wake.id]: 4, [pee.id]: 9 })

    expect(await db.events.get(wake.id)).toMatchObject({ seq: 4, syncState: 'synced' })
    expect(await db.events.get(pee.id)).toMatchObject({ seq: 9, syncState: 'synced' })
  })

  it('pendingEvents orders by loggedAt ascending', async () => {
    const wake = makeAppEvent()
    const pee = makeAppEvent({
      id: peeId,
      type: 'toilet',
      time: '2026-12-29T07:10:00.000Z',
      loggedAt: '2026-12-29T07:10:00.000Z',
      details: { kind: 'pee', place: 'outside' },
    })
    // Insert out of order so the assertion proves the query sorts.
    await addPendingEvent(pee)
    await addPendingEvent(wake)

    expect((await pendingEvents()).map((event) => event.id)).toEqual([wake.id, pee.id])
  })

  it('upsertPulled inserts unseen events and returns the max seq as cursor', async () => {
    const wake = makeWireEvent({ seq: 2 })
    const pee = makeWireEvent({
      id: peeId,
      type: 'toilet',
      seq: 7,
      details: { kind: 'pee', place: 'outside' },
    })

    const cursor = await upsertPulled([wake, pee])

    expect(cursor).toBe(7)
    expect(await getCursor()).toBe(7)
    expect((await allEvents()).map((event) => event.id).sort()).toEqual([wake.id, pee.id].sort())
    expect(await db.events.get(wake.id)).toMatchObject({ seq: 2, syncState: 'synced', author: 'alice' })
  })

  it('a pulled tombstone wins over an older synced copy', async () => {
    await upsertPulled([makeWireEvent({ seq: 2 })])

    await upsertPulled([makeWireEvent({ seq: 3, tombstoned: true })])

    expect(await db.events.get(wakeId)).toMatchObject({ seq: 3, tombstoned: true, syncState: 'synced' })
  })

  it('a pulled older copy never un-tombstones a stored tombstone', async () => {
    await upsertPulled([makeWireEvent({ seq: 5, tombstoned: true })])

    await upsertPulled([makeWireEvent({ seq: 2, tombstoned: false })])

    expect(await db.events.get(wakeId)).toMatchObject({ seq: 5, tombstoned: true })
    expect(await allEvents()).toHaveLength(1)
  })

  it('getCursor starts at 0 and follows upserts', async () => {
    expect(await getCursor()).toBe(0)

    expect(await upsertPulled([makeWireEvent({ seq: 4 })])).toBe(4)
    expect(await getCursor()).toBe(4)
    expect(await upsertPulled([makeWireEvent({ id: peeId, seq: 2 })])).toBe(4)
    expect(await getCursor()).toBe(4)
  })

  it('a pulled event replaces a pending row with the same id', async () => {
    await addPendingEvent(makeAppEvent())

    await upsertPulled([makeWireEvent({ seq: 6, author: 'bob' })])

    expect(await db.events.get(wakeId)).toMatchObject({
      seq: 6,
      author: 'bob',
      syncState: 'synced',
      tombstoned: false,
    })
    expect(await pendingEvents()).toHaveLength(0)
  })

  it('an equal-seq live pull does not overwrite a stored copy', async () => {
    const original = makeWireEvent({ seq: 4 })
    await upsertPulled([original])

    await upsertPulled([
      makeWireEvent({
        seq: 4,
        author: 'bob',
        time: '2026-12-29T09:00:00.000Z',
        loggedAt: '2026-12-29T09:00:00.000Z',
      }),
    ])

    expect(await db.events.get(wakeId)).toMatchObject({
      seq: 4,
      author: 'alice',
      time: original.time,
      loggedAt: original.loggedAt,
    })
  })

  it('an equal-seq live pull fills a missing author', async () => {
    await addPendingEvent(makeAppEvent())
    await markSynced([wakeId], { [wakeId]: 4 })

    await upsertPulled([makeWireEvent({ seq: 4, author: 'alice' })])

    expect(await db.events.get(wakeId)).toMatchObject({
      seq: 4,
      author: 'alice',
      syncState: 'synced',
    })
  })

  it('an equal-seq tombstone still wins', async () => {
    await upsertPulled([makeWireEvent({ seq: 4 })])

    await upsertPulled([makeWireEvent({ seq: 4, tombstoned: true })])

    expect(await db.events.get(wakeId)).toMatchObject({ seq: 4, tombstoned: true })
  })

  it('a newer live pull never un-tombstones a stored tombstone', async () => {
    await upsertPulled([makeWireEvent({ seq: 5, tombstoned: true })])

    await upsertPulled([makeWireEvent({ seq: 6, tombstoned: false })])

    expect(await db.events.get(wakeId)).toMatchObject({ seq: 5, tombstoned: true })
  })

  it('addPendingEvent never un-tombstones a stored tombstone', async () => {
    await upsertPulled([makeWireEvent({ seq: 5, tombstoned: true })])

    await addPendingEvent(makeAppEvent({ tombstoned: false }))

    expect(await db.events.get(wakeId)).toMatchObject({ tombstoned: true })
  })
})
