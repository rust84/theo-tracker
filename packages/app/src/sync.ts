import type { AppEvent } from '@theo/shared'
import { openStream, postBatch, pullSince } from './api'
import { db, getCursor, markSynced, pendingEvents, upsertPulled } from './db'

export async function sync(): Promise<{ pushed: number; pulled: number }> {
  // Keep an immutable snapshot: a row may be changed while its push is in flight.
  const snapshot = (await pendingEvents()).map(toAppEvent)
  let pushed = 0

  if (snapshot.length > 0) {
    const { saved } = await postBatch(snapshot)
    pushed = snapshot.length

    const seqs: Record<string, number> = {}
    for (const event of saved) {
      seqs[event.id] = event.seq
    }

    await markUnchangedSynced(snapshot, seqs)
  }

  const cursor = await getCursor()
  const { events } = await pullSince(cursor)
  await upsertPulled(events)

  return { pushed, pulled: events.length }
}

export function startLiveUpdates(): () => void {
  let stopped = false
  let closeStream: (() => void) | undefined

  const eventWindow = typeof window === 'undefined' ? undefined : window
  const eventDocument = typeof document === 'undefined' ? undefined : document

  const runSync = (): void => {
    // A failed sync is retried by the next online/visibility event. Logging
    // remains available against IndexedDB regardless of the network result.
    void sync().catch(() => undefined)
  }

  const onVisibilityChange = (): void => {
    if (eventDocument?.visibilityState === 'visible') runSync()
  }

  const openLiveStream = async (): Promise<void> => {
    const cursor = await getCursor()
    if (stopped) return

    closeStream = openStream(cursor, (events) => {
      if (stopped) return
      void upsertPulled(events).catch(() => undefined)
    })
  }

  // Open the stream after the initial sync so its cursor includes the pull.
  // A failed initial sync must not prevent live updates from starting.
  void sync()
    .catch(() => undefined)
    .then(openLiveStream)
    .catch(() => undefined)

  eventWindow?.addEventListener('online', runSync)
  eventDocument?.addEventListener('visibilitychange', onVisibilityChange)

  return () => {
    stopped = true
    eventWindow?.removeEventListener('online', runSync)
    eventDocument?.removeEventListener('visibilitychange', onVisibilityChange)
    closeStream?.()
  }
}

function toAppEvent(event: AppEvent): AppEvent {
  // Dexie rows also carry syncState/seq/author; do not put those internal
  // fields on the wire when the repository returns them as AppEvent[].
  const appEvent: AppEvent = {
    id: event.id,
    type: event.type,
    time: event.time,
    loggedAt: event.loggedAt,
    tombstoned: event.tombstoned,
  }
  if (event.details !== undefined) appEvent.details = event.details
  if (event.replacesId !== undefined) appEvent.replacesId = event.replacesId
  return appEvent
}

function eventContent(event: AppEvent): string {
  return JSON.stringify({
    type: event.type,
    time: event.time,
    loggedAt: event.loggedAt,
    tombstoned: event.tombstoned,
    replacesId: event.replacesId,
    details: event.details,
  })
}

async function markUnchangedSynced(
  snapshot: AppEvent[],
  seqs: Record<string, number>,
): Promise<void> {
  const ids = snapshot.map((event) => event.id)

  // Read and update in one Dexie transaction so a concurrent local change
  // cannot slip between the content check and markSynced's blind update.
  await db.transaction('rw', db.events, async () => {
    const currentRows = await db.events.where('id').anyOf(ids).toArray()
    const currentById = new Map(currentRows.map((row) => [row.id, row]))
    const unchanged = snapshot.filter((event) => {
      const current = currentById.get(event.id)
      return current !== undefined && eventContent(current) === eventContent(event)
    })

    if (unchanged.length > 0) {
      await markSynced(
        unchanged.map((event) => event.id),
        seqs,
      )
    }
  })
}
