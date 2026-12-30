import type { AppEvent, WireEvent } from '@theo/shared'

export async function postBatch(
  events: AppEvent[],
): Promise<{ saved: { id: string; seq: number }[] }> {
  const response = await fetch('/api/events/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ events }),
  })
  throwForError(response)
  return (await response.json()) as { saved: { id: string; seq: number }[] }
}

export async function pullSince(
  seq: number,
): Promise<{ events: WireEvent[]; cursor: number }> {
  const response = await fetch(`/api/events?since=${encodeURIComponent(seq)}`)
  throwForError(response)
  return (await response.json()) as { events: WireEvent[]; cursor: number }
}

export function openStream(
  since: number,
  onEvents: (es: WireEvent[]) => void,
): () => void {
  const source = new EventSource(`/api/events/stream?since=${encodeURIComponent(since)}`)

  // Leave source.onerror unset: EventSource cannot introspect HTTP status codes;
  // 401-driven re-login is handled by the next visibility-sync.
  source.onmessage = (event: MessageEvent<string>) => {
    const payload = JSON.parse(event.data) as { events: WireEvent[]; cursor: number }
    onEvents(payload.events)
  }

  return () => {
    source.onmessage = null
    source.close()
  }
}

function throwForError(response: Response): void {
  if (response.ok) return

  if (response.status === 401 && typeof window !== 'undefined') {
    window.location.assign('/auth/login')
  }

  throw new Error(`API request failed with status ${response.status}`)
}
