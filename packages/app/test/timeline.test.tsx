// @vitest-environment jsdom
import type { AppEvent, WireEvent } from '@theo/shared'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addPendingEvent, allEvents, db, pendingEvents, upsertPulled } from '../src/db'
import { deleteEvent, replaceEvent } from '../src/events-ui'
import { groupEventsByDay } from '../src/insights'
import { EntrySheet } from '../src/ui/EntrySheet'
import { Timeline } from '../src/ui/Timeline'

const wakeId = '40000000-0000-4000-8000-000000000001'
const peeId = '40000000-0000-4000-8000-000000000002'
const pooId = '40000000-0000-4000-8000-000000000003'
const deletedId = '40000000-0000-4000-8000-000000000004'
const correctionId = '40000000-0000-4000-8000-000000000005'
const pulledId = '40000000-0000-4000-8000-000000000006'
const now = new Date(2026, 11, 29, 8, 0)

function localTime(day: number, hour: number, minute: number): string {
  return new Date(2026, 11, day, hour, minute).toISOString()
}

function makeEvent(overrides: Partial<AppEvent> = {}): AppEvent {
  return {
    id: wakeId,
    type: 'wake',
    time: localTime(29, 6, 50),
    loggedAt: localTime(29, 6, 50),
    tombstoned: false,
    ...overrides,
  }
}

function makeWireEvent(overrides: Partial<WireEvent> = {}): WireEvent {
  return {
    ...makeEvent(),
    seq: 1,
    author: 'alice',
    householdId: 'theo',
    ...overrides,
  }
}

describe('timeline', () => {
  beforeEach(async () => {
    await db.open()
    await db.events.clear()
    await db.meta.clear()
  })

  afterEach(() => {
    cleanup()
    db.close()
  })

  it('groups into Today/Yesterday by event time, sorted desc within day', () => {
    const wake = makeEvent()
    const pee = makeEvent({
      id: peeId,
      type: 'toilet',
      time: localTime(29, 7, 10),
      loggedAt: localTime(29, 7, 10),
      details: { kind: 'pee', place: 'outside' },
    })
    const poo = makeEvent({
      id: pooId,
      type: 'toilet',
      time: localTime(28, 21, 0),
      loggedAt: localTime(28, 21, 0),
      details: { kind: 'poo', place: 'accident' },
    })

    const groups = groupEventsByDay([wake, poo, pee], now)

    expect(groups.map((group) => group.label)).toEqual(['Today', 'Yesterday'])
    expect(groups[0].events.map((event) => event.id)).toEqual([pee.id, wake.id])
    expect(groups[1].events.map((event) => event.id)).toEqual([poo.id])
  })

  it('renders a walk event with the Walk label', async () => {
    await addPendingEvent(makeEvent({ type: 'walk', time: localTime(29, 8, 5), loggedAt: localTime(29, 8, 5) }))

    render(<Timeline onOpen={() => undefined} />)

    expect(await screen.findByRole('button', { name: '08:05 Walk' })).toBeTruthy()
  })

  it('renders a sleep entry with the Slept label', async () => {
    await addPendingEvent(makeEvent({ type: 'sleep', time: localTime(29, 8, 5), loggedAt: localTime(29, 8, 5) }))
    render(<Timeline onOpen={() => undefined} />)
    expect(await screen.findByRole('button', { name: '08:05 Slept' })).toBeTruthy()
  })

  it('excludes tombstoned events', async () => {
    await addPendingEvent(makeEvent({ id: wakeId, time: localTime(29, 8, 5) }))
    await addPendingEvent(
      makeEvent({
        id: deletedId,
        time: localTime(29, 8, 6),
        loggedAt: localTime(29, 8, 6),
        tombstoned: true,
      }),
    )

    render(<Timeline onOpen={() => undefined} />)

    expect(await screen.findByText('08:05')).toBeTruthy()
    expect(screen.queryByText('08:06')).toBeNull()
  })

  it('exposes a spoken-friendly accessible name on entries', async () => {
  await addPendingEvent(makeEvent({ id: peeId, type: 'toilet', details: { kind: 'pee', place: 'outside' }, time: localTime(29, 7, 10), loggedAt: localTime(29, 7, 10) }))
  render(<Timeline onOpen={() => {}} />)
  const entry = await screen.findByRole('button', { name: '07:10 Pee Outside' })
  expect(entry.getAttribute('aria-label')).toBe('07:10 Pee Outside')
})

it('handles a future-dated event without breaking grouping', () => {
    const futureTime = new Date(now.getTime() + 90 * 60 * 1000)
    const future = makeEvent({
      time: futureTime.toISOString(),
      loggedAt: futureTime.toISOString(),
    })

    const groups = groupEventsByDay([future], now)

    expect(groups).toHaveLength(1)
    expect(groups[0].label).toBe('Today')
    expect(groups[0].events.map((event) => event.id)).toEqual([future.id])
  })

  it('correction tombstones the original (pending again, so it drains in the outbox) and writes a pending replacement with the new time and same details', async () => {
    const original = makeWireEvent({
      id: correctionId,
      type: 'toilet',
      time: localTime(29, 9, 0),
      loggedAt: localTime(29, 9, 0),
      details: { kind: 'poo', place: 'pad' },
      seq: 12,
      author: 'alice',
    })
    await upsertPulled([original])
    const corrected = new Date(2026, 11, 29, 9, 15)
    const before = Date.now()

    await replaceEvent(original.id, corrected)

    const rows = await allEvents()
    expect(rows).toHaveLength(2)
    const tombstone = await db.events.get(original.id)
    expect(tombstone).toMatchObject({
      time: original.time,
      details: original.details,
      tombstoned: true,
      syncState: 'pending',
    })
    expect(tombstone?.seq).toBeUndefined()
    expect(tombstone?.author).toBe('alice')

    const replacement = rows.find((event) => event.id !== original.id)
    expect(replacement).toBeDefined()
    if (replacement === undefined) throw new Error('replacement was not written')
    expect(replacement).toMatchObject({
      replacesId: original.id,
      type: original.type,
      details: original.details,
      time: corrected.toISOString(),
      tombstoned: false,
      syncState: 'pending',
    })
    expect(replacement.id).not.toBe(original.id)
    expect(replacement.seq).toBeUndefined()
    expect(replacement.author).toBeUndefined()
    expect(Date.parse(replacement.loggedAt)).toBeGreaterThanOrEqual(before)
    expect(Date.parse(replacement.loggedAt)).toBeLessThanOrEqual(Date.now())
  })

  it('keeps the creator audit line on a replacement before sync', async () => {
    const original = makeWireEvent({
      id: correctionId,
      seq: 12,
      author: 'alice',
    })
    await upsertPulled([original])

    await replaceEvent(original.id, new Date(2026, 11, 29, 9, 15))
    const replacement = (await allEvents()).find((event) => event.id !== original.id)
    if (replacement === undefined) throw new Error('replacement was not written')

    render(
      <Timeline
        onOpen={() => undefined}
        editor={{
          eventId: replacement.id,
          onCorrect: () => undefined,
          onDelete: () => undefined,
          onCancel: () => undefined,
        }}
      />,
    )

    expect(await screen.findByText(/Created by alice/)).toBeTruthy()
    expect(screen.queryByText(/Last modified by/)).toBeNull()
  })

  it('preserves an existing correction link on the tombstone when correcting a replacement', async () => {
    const original = makeWireEvent({
      id: correctionId,
      replacesId: wakeId,
      seq: 12,
      author: 'alice',
    })
    await upsertPulled([original])

    await replaceEvent(original.id, new Date(2026, 11, 29, 9, 15))

    expect(await db.events.get(original.id)).toMatchObject({
      tombstoned: true,
      replacesId: wakeId,
    })
  })

  it('flipping a sleep entry to woke tombstones the original and writes a woke replacement', async () => {
    const original = makeWireEvent({ id: correctionId, type: 'sleep', seq: 12, author: 'alice' })
    await upsertPulled([original])

    await replaceEvent(original.id, new Date(2026, 11, 29, 9, 15), 'wake')

    const rows = await allEvents()
    expect(rows).toHaveLength(2)
    expect(await db.events.get(original.id)).toMatchObject({
      type: 'sleep',
      tombstoned: true,
      syncState: 'pending',
      author: 'alice',
    })
    const replacement = rows.find((event) => event.id !== original.id)
    if (replacement === undefined) throw new Error('replacement was not written')
    expect(replacement).toMatchObject({
      replacesId: original.id,
      type: 'wake',
      tombstoned: false,
      syncState: 'pending',
      time: new Date(2026, 11, 29, 9, 15).toISOString(),
    })
  })

  it('a flip with the time unchanged still replaces', async () => {
    const original = makeWireEvent({ id: correctionId, type: 'sleep', seq: 12, author: 'alice' })
    await upsertPulled([original])

    await replaceEvent(original.id, new Date(original.time), 'wake')

    expect(await allEvents()).toHaveLength(2)
    expect(await db.events.get(original.id)).toMatchObject({ tombstoned: true })
  })

  it('saving with neither time nor type changed writes nothing', async () => {
    const original = makeWireEvent({ id: correctionId, type: 'sleep', seq: 12, author: 'alice' })
    await upsertPulled([original])

    await replaceEvent(original.id, new Date(original.time))
    await replaceEvent(original.id, new Date(original.time), 'sleep')

    expect(await allEvents()).toHaveLength(1)
    expect(await db.events.get(original.id)).toMatchObject({ tombstoned: false })
  })

  it('a save that only drops sub-minute precision writes nothing', async () => {
    // A freshly logged event carries milliseconds; the editor's datetime-local
    // input submits minute precision, so an untouched save must not replace.
    const original = makeWireEvent({
      id: correctionId,
      type: 'sleep',
      time: new Date(2026, 11, 29, 9, 0, 0, 123).toISOString(),
      loggedAt: new Date(2026, 11, 29, 9, 0, 0, 123).toISOString(),
      seq: 12,
      author: 'alice',
    })
    await upsertPulled([original])

    await replaceEvent(original.id, new Date(2026, 11, 29, 9, 0))

    expect(await allEvents()).toHaveLength(1)
    expect(await db.events.get(original.id)).toMatchObject({ tombstoned: false })
  })

  it('delete marks the original tombstoned and pending, with no replacement', async () => {
    const original = makeWireEvent({
      id: correctionId,
      seq: 12,
      author: 'alice',
    })
    await upsertPulled([original])

    await deleteEvent(original.id)

    expect(await allEvents()).toHaveLength(1)
    const tombstone = await db.events.get(original.id)
    expect(tombstone).toMatchObject({
      tombstoned: true,
      syncState: 'pending',
      time: original.time,
    })
    expect(tombstone?.seq).toBeUndefined()
    expect(tombstone?.author).toBe('alice')
  })

  it('timeline re-renders when a pulled event is upserted', async () => {
    render(<Timeline onOpen={() => undefined} />)
    expect(await screen.findByText('No entries yet')).toBeTruthy()

    const pulled = makeWireEvent({
      id: pulledId,
      type: 'toilet',
      time: localTime(29, 7, 10),
      loggedAt: localTime(29, 7, 10),
      details: { kind: 'pee', place: 'outside' },
      seq: 4,
    })
    await act(async () => {
      await upsertPulled([pulled])
    })

    expect(await screen.findByText('07:10')).toBeTruthy()
  })

  it('renders the correction form inside the selected entry row after its button', async () => {
    await addPendingEvent(makeEvent())
    render(
      <Timeline
        onOpen={() => undefined}
        editor={{
          eventId: wakeId,
          onCorrect: () => undefined,
          onDelete: () => undefined,
          onCancel: () => undefined,
        }}
      />,
    )

    const entry = await screen.findByRole('button', { name: '06:50 Woke' })
    const heading = screen.getByRole('heading', { name: 'Correct entry' })
    const form = heading.closest('form')

    expect(form).not.toBeNull()
    expect(entry.nextElementSibling).toBe(form)
    expect(heading.closest('li')).toBe(entry.closest('li'))
  })

  it('shows audit details only when the selected entry has audit data', async () => {
    const original = makeWireEvent({
      id: correctionId,
      time: localTime(29, 9, 0),
      loggedAt: localTime(29, 9, 0),
      tombstoned: true,
      seq: 12,
      author: 'alice',
    })
    const correction = makeWireEvent({
      id: pulledId,
      replacesId: original.id,
      time: localTime(29, 9, 15),
      loggedAt: localTime(29, 9, 15),
      seq: 13,
      author: 'bob',
    })
    await upsertPulled([original, correction])
    await addPendingEvent(makeEvent())
    const editor = (eventId: string) => ({
      eventId,
      onCorrect: () => undefined,
      onDelete: () => undefined,
      onCancel: () => undefined,
    })

    const view = render(<Timeline onOpen={() => undefined} editor={editor(wakeId)} />)
    expect(await screen.findByRole('heading', { name: 'Correct entry' })).toBeTruthy()
    expect(screen.queryByText(/Created by|Last modified by/)).toBeNull()

    view.rerender(<Timeline onOpen={() => undefined} editor={editor(pulledId)} />)
    expect(await screen.findByText(/Created by alice/)).toBeTruthy()
    expect(screen.getByText(/Last modified by bob/)).toBeTruthy()
  })

  it('correction on a tombstoned row is a no-op', async () => {
    const original = makeWireEvent({
      id: correctionId,
      tombstoned: true,
      seq: 12,
      author: 'alice',
    })
    await upsertPulled([original])

    await replaceEvent(original.id, new Date(2026, 11, 29, 9, 15))

    expect(await allEvents()).toHaveLength(1)
    expect(await db.events.get(original.id)).toMatchObject({
      tombstoned: true,
      syncState: 'synced',
      seq: 12,
      author: 'alice',
    })
    expect(await pendingEvents()).toHaveLength(0)
  })

  it('delete on a tombstoned row is a no-op', async () => {
    const original = makeWireEvent({
      id: correctionId,
      tombstoned: true,
      seq: 12,
      author: 'alice',
    })
    await upsertPulled([original])

    await deleteEvent(original.id)

    expect(await allEvents()).toHaveLength(1)
    expect(await db.events.get(original.id)).toMatchObject({
      tombstoned: true,
      syncState: 'synced',
      seq: 12,
      author: 'alice',
    })
    expect(await pendingEvents()).toHaveLength(0)
  })

  it('uses day keys rather than colliding display labels', () => {
    const oldEvent = makeEvent({
      id: '40000000-0000-4000-8000-000000000007',
      time: new Date(2024, 11, 29, 12, 0).toISOString(),
      loggedAt: new Date(2024, 11, 29, 12, 0).toISOString(),
    })
    const newEvent = makeEvent({
      id: '40000000-0000-4000-8000-000000000008',
      time: new Date(2030, 11, 29, 12, 0).toISOString(),
      loggedAt: new Date(2030, 11, 29, 12, 0).toISOString(),
    })

    const groups = groupEventsByDay([oldEvent, newEvent], new Date(2031, 0, 1, 8, 0))

    expect(groups.map((group) => group.label)).toEqual(['Sun 29 Dec', 'Sun 29 Dec'])
    expect(groups.map((group) => group.key)).toEqual(['2030-12-29', '2024-12-29'])
  })

  it('EntrySheet submits the corrected datetime-local value', () => {
    const onCorrect = vi.fn()
    const event = makeEvent({ type: 'toilet', details: { kind: 'pee', place: 'outside' }, time: localTime(29, 9, 0) })
    render(<EntrySheet event={event} onCorrect={onCorrect} onDelete={() => undefined} onCancel={() => undefined} />)

    const input = screen.getByLabelText('Time') as HTMLInputElement
    expect(input.type).toBe('datetime-local')
    expect(input.value).toBe('2026-12-29T09:00')
    fireEvent.change(input, { target: { value: '2026-12-29T09:15' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(onCorrect).toHaveBeenCalledWith('2026-12-29T09:15', undefined)
  })

  it('shows a Sleep/Woke selector only on sleep and wake entries', async () => {
    const sleep = makeWireEvent({ id: correctionId, type: 'sleep', seq: 12, author: 'alice' })
    await upsertPulled([sleep])
    render(
      <Timeline
        onOpen={() => undefined}
        editor={{
          eventId: sleep.id,
          onCorrect: vi.fn(),
          onDelete: () => undefined,
          onCancel: () => undefined,
        }}
      />,
    )

    const wokeButton = await screen.findByRole('button', { name: 'Woke' })
    expect(wokeButton.getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByRole('button', { name: 'Sleep' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('defaults the selector to the event type on a wake entry', async () => {
    const wake = makeWireEvent({ id: correctionId, type: 'wake', seq: 12, author: 'alice' })
    await upsertPulled([wake])
    render(
      <Timeline
        onOpen={() => undefined}
        editor={{
          eventId: wake.id,
          onCorrect: vi.fn(),
          onDelete: () => undefined,
          onCancel: () => undefined,
        }}
      />,
    )

    const sleepButton = await screen.findByRole('button', { name: 'Sleep' })
    expect(sleepButton.getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByRole('button', { name: 'Woke' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('saving a flipped entry calls onCorrect with the new type', async () => {
    const sleep = makeWireEvent({ id: correctionId, type: 'sleep', seq: 12, author: 'alice' })
    await upsertPulled([sleep])
    const onCorrect = vi.fn()
    render(
      <Timeline
        onOpen={() => undefined}
        editor={{
          eventId: sleep.id,
          onCorrect,
          onDelete: () => undefined,
          onCancel: () => undefined,
        }}
      />,
    )

    await screen.findByRole('button', { name: 'Woke' })
    fireEvent.click(screen.getByRole('button', { name: 'Woke' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(onCorrect).toHaveBeenCalledWith(expect.any(String), 'wake')
  })

  it('renders no selector on a feed entry', async () => {
    const feed = makeWireEvent({ id: correctionId, type: 'feed', seq: 12, author: 'alice' })
    await upsertPulled([feed])
    render(
      <Timeline
        onOpen={() => undefined}
        editor={{
          eventId: feed.id,
          onCorrect: vi.fn(),
          onDelete: () => undefined,
          onCancel: () => undefined,
        }}
      />,
    )
    await screen.findByText('Correct entry')

    expect(screen.queryByRole('button', { name: 'Sleep' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Woke' })).toBeNull()
  })

  it('keeps the creator audit line on a flipped replacement before sync', async () => {
    const original = makeWireEvent({ id: correctionId, type: 'sleep', seq: 12, author: 'alice' })
    await upsertPulled([original])

    await replaceEvent(original.id, new Date(2026, 11, 29, 9, 15), 'wake')
    const replacement = (await allEvents()).find((event) => event.id !== original.id)
    if (replacement === undefined) throw new Error('replacement was not written')

    render(
      <Timeline
        onOpen={() => undefined}
        editor={{
          eventId: replacement.id,
          onCorrect: () => undefined,
          onDelete: () => undefined,
          onCancel: () => undefined,
        }}
      />,
    )

    expect(await screen.findByText(/Created by alice/)).toBeTruthy()
    expect(screen.queryByText(/Last modified by/)).toBeNull()
  })

  it('EntrySheet cancel closes without correcting or deleting', () => {
    const onCancel = vi.fn()
    const onCorrect = vi.fn()
    const onDelete = vi.fn()
    render(
      <EntrySheet
        event={makeEvent()}
        onCorrect={onCorrect}
        onDelete={onDelete}
        onCancel={onCancel}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onCorrect).not.toHaveBeenCalled()
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('EntrySheet first Delete tap asks for confirmation without deleting', () => {
    const onDelete = vi.fn()
    render(
      <EntrySheet
        event={makeEvent()}
        onCorrect={() => undefined}
        onDelete={onDelete}
        onCancel={() => undefined}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))

    expect(onDelete).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Confirm delete?' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }))
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy()
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('EntrySheet confirm delete deletes the selected event', () => {
    const onDelete = vi.fn()
    render(
      <EntrySheet
        event={makeEvent()}
        onCorrect={() => undefined}
        onDelete={onDelete}
        onCancel={() => undefined}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete?' }))

    expect(onDelete).toHaveBeenCalledTimes(1)
  })
})
