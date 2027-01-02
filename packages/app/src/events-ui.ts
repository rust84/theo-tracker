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

// The editor's datetime-local input expresses time to the minute, so the
// no-op guard compares at that same precision: a sub-minute difference is
// inexpressible in the UI and must not trigger a replacement.
// A datetime-local value picked in the local DST gap hour parses to a shifted instant, so an untouched save can compare unequal and write a replacement.
// Harmless (append-only): worst case a fabricated 'Last modified by' line for that hour.
function minuteLocal(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value
  const pad = (part: number): string => String(part).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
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

    // A save that changes neither time nor type writes nothing. Compare at
    // the minute precision the editor's datetime-local input can express.
    if (
      (newType === undefined || newType === stored.type) &&
      minuteLocal(newTime) === minuteLocal(stored.time)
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
