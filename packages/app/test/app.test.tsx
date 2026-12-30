// @vitest-environment jsdom
import type { AppEvent } from '@theo/shared'
import { cleanup, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '../src/App'
import { addPendingEvent, db } from '../src/db'
import { startLiveUpdates } from '../src/sync'

vi.mock('../src/sync', () => ({
  startLiveUpdates: vi.fn(() => vi.fn()),
  sync: vi.fn().mockResolvedValue({ pushed: 0, pulled: 0 }),
}))

const startLiveUpdatesMock = vi.mocked(startLiveUpdates)

function localTime(hour: number, minute: number): string {
  return new Date(2026, 11, 29, hour, minute).toISOString()
}

function pooEvent(): AppEvent {
  return {
    id: '50000000-0000-4000-8000-000000000001',
    type: 'toilet',
    time: localTime(7, 30),
    loggedAt: localTime(7, 30),
    tombstoned: false,
    details: { kind: 'poo', place: 'outside' },
  }
}

beforeEach(async () => {
  await db.open()
  await db.events.clear()
  await db.meta.clear()
  startLiveUpdatesMock.mockClear()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  db.close()
})

it('starts live updates and renders the badge and timeline below the logging buttons', async () => {
  await addPendingEvent(pooEvent())
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 29, 8, 0))

  const { container } = render(<App />)

  expect(container.firstElementChild?.firstElementChild?.querySelector('button')?.textContent).toBe('Pee')
  expect(startLiveUpdatesMock).toHaveBeenCalledTimes(1)
  expect(await screen.findByText('Yes')).toBeTruthy()
  expect(screen.getByRole('heading', { name: 'Pooed today?' })).toBeTruthy()
  expect(screen.getByRole('heading', { name: 'Timeline' })).toBeTruthy()
  expect(screen.getAllByRole('button')[0].textContent).toBe('Pee')
})
