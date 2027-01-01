import { describe, expect, it } from 'vitest'
import { entryAudit } from '../src/audit'
import type { StoredEvent } from '../src/db'

function makeEvent(overrides: Partial<StoredEvent> = {}): StoredEvent {
  return {
    id: 'original',
    type: 'wake',
    time: '2026-12-29T06:50:00.000Z',
    loggedAt: '2026-12-29T06:50:00.000Z',
    tombstoned: false,
    ...overrides,
  }
}

describe('entryAudit', () => {
  it('uses an unmodified event as its own creator', () => {
    const event = makeEvent({ author: 'alice', loggedAt: '2026-12-29T06:50:00.000Z' })

    expect(entryAudit([event], event)).toEqual({
      creator: { author: 'alice', loggedAt: '2026-12-29T06:50:00.000Z' },
    })
  })

  it('treats an event without replacesId as unmodified', () => {
    const event = makeEvent({ author: 'alice', replacesId: undefined })

    expect(entryAudit([event], event)).toEqual({
      creator: { author: 'alice', loggedAt: '2026-12-29T06:50:00.000Z' },
    })
  })

  it('follows multiple corrections to the oldest creator', () => {
    const original = makeEvent({ author: 'alice', loggedAt: '2026-12-29T06:50:00.000Z' })
    const middle = makeEvent({
      id: 'middle',
      replacesId: original.id,
      author: 'bob',
      loggedAt: '2026-12-29T07:00:00.000Z',
    })
    const latest = makeEvent({
      id: 'latest',
      replacesId: middle.id,
      author: 'carol',
      loggedAt: '2026-12-29T07:15:00.000Z',
    })

    expect(entryAudit([latest, original, middle], latest)).toEqual({
      creator: { author: 'alice', loggedAt: '2026-12-29T06:50:00.000Z' },
      modifier: { author: 'carol', loggedAt: '2026-12-29T07:15:00.000Z' },
    })
  })

  it('omits the modifier when the current event has no author', () => {
    const original = makeEvent({ author: 'alice' })
    const correction = makeEvent({ id: 'correction', replacesId: original.id })

    expect(entryAudit([original, correction], correction)).toEqual({
      creator: { author: 'alice', loggedAt: '2026-12-29T06:50:00.000Z' },
    })
  })

  it('omits the creator when the original event is missing', () => {
    const correction = makeEvent({
      id: 'correction',
      replacesId: 'missing',
      author: 'carol',
      loggedAt: '2026-12-29T07:15:00.000Z',
    })

    expect(entryAudit([correction], correction)).toEqual({
      modifier: { author: 'carol', loggedAt: '2026-12-29T07:15:00.000Z' },
    })
  })

  it('omits the creator when the oldest event has no author', () => {
    const original = makeEvent()
    const correction = makeEvent({
      id: 'correction',
      replacesId: original.id,
      author: 'carol',
      loggedAt: '2026-12-29T07:15:00.000Z',
    })

    expect(entryAudit([original, correction], correction)).toEqual({
      modifier: { author: 'carol', loggedAt: '2026-12-29T07:15:00.000Z' },
    })
  })

  it('stops at a correction cycle without guessing a creator', () => {
    const first = makeEvent({ id: 'first', replacesId: 'second' })
    const second = makeEvent({ id: 'second', replacesId: 'first' })

    expect(entryAudit([first, second], first)).toEqual({})
  })
})
