// @vitest-environment jsdom
import React from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { allEvents, db } from '../src/db'
import { sync } from '../src/sync'
import { LogButtons } from '../src/ui/LogButtons'

vi.mock('../src/sync', () => ({
  sync: vi.fn().mockResolvedValue({ pushed: 0, pulled: 0 }),
}))

const syncMock = vi.mocked(sync)

describe('logging UI', () => {
  beforeEach(async () => {
    await db.open()
    await db.events.clear()
    await db.meta.clear()
    syncMock.mockClear()
  })

  afterEach(() => {
    cleanup()
    db.close()
  })

  it('renders the four buttons with exact labels', () => {
    render(<LogButtons onLogged={() => undefined} />)

    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Pee',
      'Poo',
      'Ate',
      'Woke',
    ])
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
    expect(event).not.toHaveProperty('details.amount')
    expect(event).toMatchObject({ syncState: 'pending' })
  })

  it('wake writes a wake event immediately (no sheet)', async () => {
    const user = userEvent.setup()
    render(<LogButtons onLogged={() => undefined} />)

    await user.click(screen.getByRole('button', { name: 'Woke' }))

    await waitFor(async () => {
      expect(await allEvents()).toHaveLength(1)
    })
    const [event] = await allEvents()
    expect(event.type).toBe('wake')
    expect(event.details).toBeUndefined()
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    expect(syncMock).toHaveBeenCalledTimes(1)
  })
})
