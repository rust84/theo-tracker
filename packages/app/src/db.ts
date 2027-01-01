import type { AppEvent, WireEvent } from '@theo/shared'
import Dexie, { type Table } from 'dexie'

export type StoredEvent = AppEvent & { seq?: number; author?: string }

type EventRow = StoredEvent & {
  syncState: 'pending' | 'synced'
  householdId?: string
}

type MetaRow = { key: string; value: number }

export const db = new Dexie('theo') as Dexie & {
  events: Table<EventRow, string>
  meta: Table<MetaRow, string>
}

db.version(1).stores({
  events: 'id, seq, syncState, loggedAt, time',
  meta: 'key',
})

export async function addPendingEvent(e: AppEvent): Promise<void> {
  await db.transaction('rw', db.events, async () => {
    const stored = await db.events.get(e.id)
    await db.events.put({
      ...stored,
      ...e,
      tombstoned: stored?.tombstoned || e.tombstoned,
      syncState: 'pending',
    })
  })
}

export async function markSynced(ids: string[], seqs: Record<string, number>): Promise<void> {
  await db.transaction('rw', db.events, async () => {
    for (const id of ids) {
      const seq = seqs[id]
      if (seq === undefined) continue
      await db.events.update(id, { seq, syncState: 'synced' })
    }
  })
}

export async function upsertPulled(events: WireEvent[]): Promise<number> {
  return db.transaction('rw', db.events, db.meta, async () => {
    const cursorRow = await db.meta.get('cursor')
    let cursor = cursorRow?.value ?? 0

    for (const event of events) {
      cursor = Math.max(cursor, event.seq)
      const stored = await db.events.get(event.id)

      // A stored tombstone is final, even when a newer live copy arrives.
      if (stored?.tombstoned && !event.tombstoned) continue

      if (
        stored === undefined ||
        event.tombstoned ||
        stored.seq === undefined ||
        event.seq > stored.seq
      ) {
        await db.events.put({ ...event, syncState: 'synced' })
      } else if (
        stored !== undefined &&
        event.seq === stored.seq &&
        stored.author === undefined &&
        event.author !== undefined
      ) {
        // The push response stores seq before the authored pull arrives.
        // Fill only the missing author; other equal-seq copies stay unchanged.
        await db.events.update(stored.id, { author: event.author })
      }
    }

    await db.meta.put({ key: 'cursor', value: cursor })
    return cursor
  })
}

export async function getCursor(): Promise<number> {
  const row = await db.meta.get('cursor')
  return row?.value ?? 0
}

export async function pendingEvents(): Promise<AppEvent[]> {
  return db.events.where('syncState').equals('pending').sortBy('loggedAt')
}

export async function allEvents(): Promise<StoredEvent[]> {
  return db.events.toArray()
}
