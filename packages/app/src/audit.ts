import type { StoredEvent } from './db'

export interface AuditActor {
  author: string
  loggedAt: string
}

export interface EntryAudit {
  creator?: AuditActor
  modifier?: AuditActor
}

function actorFor(event: StoredEvent): AuditActor | undefined {
  if (event.author === undefined) return undefined
  return { author: event.author, loggedAt: event.loggedAt }
}

export function entryAudit(events: StoredEvent[], event: StoredEvent): EntryAudit {
  const audit: EntryAudit = {}
  const modifier = event.replacesId === undefined ? undefined : actorFor(event)
  if (modifier !== undefined) audit.modifier = modifier

  const eventsById = new Map(events.map((storedEvent) => [storedEvent.id, storedEvent]))
  const visited = new Set<string>()
  let current = event

  while (current.replacesId !== undefined) {
    if (visited.has(current.id)) return audit
    visited.add(current.id)

    const previous = eventsById.get(current.replacesId)
    if (previous === undefined) return audit
    current = previous
  }

  const creator = actorFor(current)
  if (creator !== undefined) audit.creator = creator
  return audit
}
