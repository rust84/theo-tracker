import type { AppEvent } from '@theo/shared'
import { db, type StoredEvent } from './db'

function tombstone(stored: StoredEvent): StoredEvent & { syncState: 'pending' } {
  const event: AppEvent = {
    id: stored.id,
    type: stored.type,
    time: stored.time,
    loggedAt: stored.loggedAt,
    tombstoned: true,
  }
  if (stored.details !== undefined) event.details = stored.details
  if (stored.replacesId !== undefined) event.replacesId = stored.replacesId

  // Keep the author locally for audit; toAppEvent strips server-only fields
  // from the pending wire snapshot.
  return {
    ...event,
    ...(stored.author === undefined ? {} : { author: stored.author }),
    syncState: 'pending',
  }
}

export async function replaceEvent(
  id: string,
  newTime: Date,
  newType?: 'sleep' | 'wake',
): Promise<void> {
  if (!Number.isFinite(newTime.getTime())) throw new Error('Invalid correction time')

  await db.transaction('rw', db.events, async () => {
    const stored = await db.events.get(id)
    // A partner may have tombstoned the row while the sheet was open.
    if (stored === undefined || stored.tombstoned) return

    // A save that changes neither time nor type writes nothing.
    if (
      (newType === undefined || newType === stored.type) &&
      newTime.getTime() === Date.parse(stored.time)
    )
      return

    await db.events.put(tombstone(stored))

    const replacement: AppEvent = {
      id: crypto.randomUUID(),
      replacesId: stored.id,
      type: newType ?? stored.type,
      time: newTime.toISOString(),
      loggedAt: new Date().toISOString(),
      tombstoned: false,
    }
    if (stored.details !== undefined) replacement.details = stored.details

    await db.events.put({ ...replacement, syncState: 'pending' })
  })
}

export async function deleteEvent(id: string): Promise<void> {
  await db.transaction('rw', db.events, async () => {
    const stored = await db.events.get(id)
    if (stored === undefined || stored.tombstoned) return
    await db.events.put(tombstone(stored))
  })
}
