// @vitest-environment jsdom
import React from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addPendingEvent, allEvents, db, upsertPulled } from '../src/db'
import { sync } from '../src/sync'
import { LogButtons } from '../src/ui/LogButtons'

vi.mock('../src/sync', () => ({
  sync: vi.fn().mockResolvedValue({ pushed: 0, pulled: 0 }),
}))

vi.mock('../src/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/db')>()
  return { ...actual, addPendingEvent: vi.fn(actual.addPendingEvent), allEvents: vi.fn(actual.allEvents) }
})

const syncMock = vi.mocked(sync)
const addPendingEventMock = vi.mocked(addPendingEvent)
const allEventsMock = vi.mocked(allEvents)

describe('logging UI', () => {
  beforeEach(async () => {
    await db.open()
    await db.events.clear()
    await db.meta.clear()
    syncMock.mockClear()
    addPendingEventMock.mockClear()
  })

  afterEach(() => {
    cleanup()
    db.close()
  })

  it('renders the five buttons with exact labels', () => {
    render(<LogButtons onLogged={() => undefined} />)

    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Pee',
      'Poo',
      'Ate',
      'Sleep',
      'Walk',
    ])
  })

  it('disables the sleep/woke button until the live query resolves', async () => {
    let resolveEvents!: (events: Awaited<ReturnType<typeof allEvents>>) => void
    const pendingEvents = new Promise<Awaited<ReturnType<typeof allEvents>>>((resolve) => {
      resolveEvents = resolve
    })
    allEventsMock.mockReturnValueOnce(pendingEvents)

    render(<LogButtons />)

    const sleepButton = screen.getByRole('button', { name: 'Sleep' }) as HTMLButtonElement
    try {
      expect(sleepButton.disabled).toBe(true)
    } finally {
      resolveEvents([])
    }
    await waitFor(() => expect(sleepButton.disabled).toBe(false))
  })

  it('pee → Outside writes a pending toilet event with place outside', async () => {
    const user = userEvent.setup()
    render(<LogButtons onLogged={() => undefined} />)

    await user.click(screen.getByRole('button', { name: 'Pee' }))
    const outside = screen.getByRole('button', { name: 'Outside' })
    expect(outside.className).toContain('bg-green-600')
    expect(outside.className).toContain('text-white')
    await user.click(outside)

    await waitFor(async () => {
      expect(await allEvents()).toHaveLength(1)
    })
    const [event] = await allEvents()
    expect(event).toMatchObject({
      type: 'toilet',
      details: { kind: 'pee', place: 'outside' },
      tombstoned: false,
      syncState: 'pending',
    })
    expect(event.time).toBe(event.loggedAt)
    expect(syncMock).toHaveBeenCalledTimes(1)
  })

  it('poo → Pad writes kind poo, place pad', async () => {
    const user = userEvent.setup()
    render(<LogButtons onLogged={() => undefined} />)

    await user.click(screen.getByRole('button', { name: 'Poo' }))
    await user.click(screen.getByRole('button', { name: 'Pad' }))

    await waitFor(async () => {
      expect(await allEvents()).toHaveLength(1)
    })
    const [event] = await allEvents()
    expect(event).toMatchObject({
      type: 'toilet',
      details: { kind: 'poo', place: 'pad' },
      syncState: 'pending',
    })
  })

  it('ate → save with empty amount writes a feed event without details.amount', async () => {
    const user = userEvent.setup()
    render(<LogButtons onLogged={() => undefined} />)

    await user.click(screen.getByRole('button', { name: 'Ate' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(async () => {
      expect(await allEvents()).toHaveLength(1)
    })
    const [event] = await allEvents()
    expect(event.type).toBe('feed')
    expect(event.details).toBeUndefined()
    expect(event).toMatchObject({ syncState: 'pending' })
  })

  it('sleep writes a sleep event immediately (no sheet)', async () => {
    const user = userEvent.setup()
    render(<LogButtons onLogged={() => undefined} />)

    await waitFor(() => expect((screen.getByRole('button', { name: 'Sleep' }) as HTMLButtonElement).disabled).toBe(false))
    await user.click(screen.getByRole('button', { name: 'Sleep' }))

    await waitFor(async () => {
      expect(await allEvents()).toHaveLength(1)
    })
    const [event] = await allEvents()
    expect(event.type).toBe('sleep')
    expect(event.details).toBeUndefined()
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    expect(syncMock).toHaveBeenCalledTimes(1)
  })

  it('woke writes a wake event while he is asleep', async () => {
    const user = userEvent.setup()
    await addPendingEvent({
      id: '51000000-0000-4000-8000-000000000001',
      type: 'sleep',
      time: new Date().toISOString(),
      loggedAt: new Date().toISOString(),
      tombstoned: false,
    })
    render(<LogButtons onLogged={() => undefined} />)

    await user.click(await screen.findByRole('button', { name: 'Woke' }))

    await waitFor(async () => {
      expect((await allEvents()).filter((event) => event.type === 'wake')).toHaveLength(1)
    })
  })

  it('a pulled partner sleep flips the button to Woke', async () => {
    render(<LogButtons />)
    expect(await screen.findByRole('button', { name: 'Sleep' })).toBeTruthy()

    await upsertPulled([{
      id: '52000000-0000-4000-8000-000000000002',
      type: 'sleep',
      time: new Date().toISOString(),
      loggedAt: new Date().toISOString(),
      tombstoned: false,
      seq: 1,
      author: 'alice',
      householdId: 'theo',
    }])

    expect(await screen.findByRole('button', { name: 'Woke' })).toBeTruthy()
  })

  it('walk writes a walk event immediately (no sheet)', async () => {
    const user = userEvent.setup()
    render(<LogButtons onLogged={() => undefined} />)

    await user.click(screen.getByRole('button', { name: 'Walk' }))

    await waitFor(async () => {
      expect(await allEvents()).toHaveLength(1)
    })
    const [event] = await allEvents()
    expect(event.type).toBe('walk')
    expect(event.details).toBeUndefined()
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    expect(syncMock).toHaveBeenCalledTimes(1)
  })

  it('contains a failed local write without logging or syncing', async () => {
    const user = userEvent.setup()
    const error = new Error('write failed')
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    addPendingEventMock.mockRejectedValueOnce(error)
    render(<LogButtons />)

    try {
      await waitFor(() => expect((screen.getByRole('button', { name: 'Sleep' }) as HTMLButtonElement).disabled).toBe(false))
      await user.click(screen.getByRole('button', { name: 'Sleep' }))

      await waitFor(() => expect(addPendingEventMock).toHaveBeenCalledTimes(1))
      expect(syncMock).not.toHaveBeenCalled()
      expect(screen.queryByRole('alert')).toBeNull()
      expect(consoleError).toHaveBeenCalledWith('Failed to log entry', error)
    } finally {
      consoleError.mockRestore()
    }
  })

  it('ignores a fast second Sleep tap', async () => {
    const user = userEvent.setup()
    render(<LogButtons />)

    await waitFor(() => expect((screen.getByRole('button', { name: 'Sleep' }) as HTMLButtonElement).disabled).toBe(false))
    await user.dblClick(screen.getByRole('button', { name: 'Sleep' }))
    await screen.findByRole('button', { name: 'Logged ✓' })

    expect(addPendingEventMock).toHaveBeenCalledTimes(1)
    expect(syncMock).toHaveBeenCalledTimes(1)
    expect(await allEvents()).toHaveLength(1)
  })

  it('cancel from the place picker returns to the grid without writing', async () => {
    const user = userEvent.setup()
    render(<LogButtons />)

    await user.click(screen.getByRole('button', { name: 'Pee' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.getByRole('button', { name: 'Pee' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Outside' })).toBeNull()
    expect(await allEvents()).toHaveLength(0)
    expect(addPendingEventMock).not.toHaveBeenCalled()
    expect(syncMock).not.toHaveBeenCalled()
  })

  it('cancel from the AteSheet returns to the grid without writing', async () => {
    const user = userEvent.setup()
    render(<LogButtons />)

    await user.click(screen.getByRole('button', { name: 'Ate' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.getByRole('button', { name: 'Ate' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    expect(await allEvents()).toHaveLength(0)
    expect(addPendingEventMock).not.toHaveBeenCalled()
    expect(syncMock).not.toHaveBeenCalled()
  })

  it('ate → whitespace-only amount is treated as empty', async () => {
    const user = userEvent.setup()
    render(<LogButtons />)

    await user.click(screen.getByRole('button', { name: 'Ate' }))
    await user.type(screen.getByLabelText('Amount'), '   ')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(async () => {
      expect(await allEvents()).toHaveLength(1)
    })
    const [event] = await allEvents()
    expect(event.type).toBe('feed')
    expect(event.details).toBeUndefined()
  })
})
