// @vitest-environment jsdom
import type { AppEvent, WireEvent } from '@theo/shared'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '../src/App'
import { addPendingEvent, db, upsertPulled } from '../src/db'
import { deleteEvent, replaceEventTime } from '../src/events-ui'
import { startLiveUpdates } from '../src/sync'

vi.mock('../src/sync', () => ({
  startLiveUpdates: vi.fn(() => vi.fn()),
  sync: vi.fn().mockResolvedValue({ pushed: 0, pulled: 0 }),
}))

vi.mock('../src/events-ui', () => ({
  replaceEventTime: vi.fn(),
  deleteEvent: vi.fn(),
}))

const startLiveUpdatesMock = vi.mocked(startLiveUpdates)
const replaceEventTimeMock = vi.mocked(replaceEventTime)
const deleteEventMock = vi.mocked(deleteEvent)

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

async function openCorrectionSheet(): Promise<void> {
  await addPendingEvent(pooEvent())
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: /07:30/ }))
  expect(screen.getByLabelText('Time')).toBeTruthy()
}

beforeEach(async () => {
  await db.open()
  await db.events.clear()
  await db.meta.clear()
  startLiveUpdatesMock.mockClear()
  replaceEventTimeMock.mockReset()
  deleteEventMock.mockReset()
  replaceEventTimeMock.mockResolvedValue(undefined)
  deleteEventMock.mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  db.close()
})

it('starts live updates and renders the badge above the logging buttons', async () => {
  await addPendingEvent(pooEvent())
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 29, 8, 0))

  const { container } = render(<App />)
  container.firstElementChild?.setAttribute('data-mark', 'v1')

  expect(container.firstElementChild?.firstElementChild?.getAttribute('aria-label')).toBe('Pooed today?')
  expect(startLiveUpdatesMock).toHaveBeenCalledTimes(1)
  expect(await screen.findByText('Yes')).toBeTruthy()
  expect(screen.getByRole('heading', { name: 'Pooed today?' })).toBeTruthy()
  expect(screen.getByRole('heading', { name: 'Timeline' })).toBeTruthy()
  expect(screen.getAllByRole('button')[0].textContent).toBe('Pee')
})

it('opening a timeline entry closes the place picker', async () => {
  await addPendingEvent({ ...pooEvent(), type: 'toilet', details: { kind: 'pee', place: 'outside' } })
  const { container } = render(<App />)
  const timelineEntry = await screen.findByRole('button', { name: /Pee Outside/ }, { timeout: 5000 })
  fireEvent.click(screen.getByRole('button', { name: 'Poo' }))
  expect(screen.getByRole('button', { name: 'Outside' })).toBeTruthy()

  fireEvent.click(timelineEntry)
  expect(await screen.findByText('Correct entry')).toBeTruthy()
  console.log('DBG-POST-SHEET:', screen.getAllByRole('button').map(b => b.getAttribute('aria-label') || b.textContent).join(' | '), '|| hidden-wrapper:', !!container.querySelector('main .hidden'))
  expect(container.querySelector('main')?.textContent).not.toContain('Nap')
}, 15000)

it('renders the correction sheet inside the selected timeline row', async () => {
  await addPendingEvent(pooEvent())
  const { container } = render(<App />)
  const entry = await screen.findByRole('button', { name: /07:30/ })
  fireEvent.click(entry)

  const heading = await screen.findByRole('heading', { name: 'Correct entry' })

  expect(heading.closest('li')).toBe(entry.closest('li'))
  expect(container.querySelector('main > form')).toBeNull()
})

it('closes the correction sheet when the selected row is tombstoned', async () => {
  await openCorrectionSheet()
  const event = pooEvent()
  const tombstone: WireEvent = {
    ...event,
    seq: 9,
    author: 'partner',
    householdId: 'theo',
    tombstoned: true,
  }

  await act(async () => {
    await upsertPulled([tombstone])
  })

  await waitFor(() => expect(screen.queryByLabelText('Time')).toBeNull())
})

it('schedules a rollover at the next local midnight', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 29, 23, 59, 0))
  const timeoutSpy = vi.spyOn(globalThis, 'setTimeout')

  try {
    render(<App />)
    expect(timeoutSpy).toHaveBeenCalledWith(expect.any(Function), 60_000)
  } finally {
    timeoutSpy.mockRestore()
  }
})

it('logs correction write failures with an operation label', async () => {
  const error = new Error('write failed')
  replaceEventTimeMock.mockRejectedValueOnce(error)
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)

  try {
    await openCorrectionSheet()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(consoleError).toHaveBeenCalledWith('Failed to correct entry', error),
    )
  } finally {
    consoleError.mockRestore()
  }
})

it('cancel closes the correction sheet without writing', async () => {
  await openCorrectionSheet()

  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

  await waitFor(() => expect(screen.queryByLabelText('Time')).toBeNull())
  expect(replaceEventTimeMock).not.toHaveBeenCalled()
  expect(deleteEventMock).not.toHaveBeenCalled()
})

it('logs delete write failures with an operation label', async () => {
  const error = new Error('write failed')
  deleteEventMock.mockRejectedValueOnce(error)
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)

  try {
    await openCorrectionSheet()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete?' }))
    await waitFor(() =>
      expect(consoleError).toHaveBeenCalledWith('Failed to delete entry', error),
    )
  } finally {
    consoleError.mockRestore()
  }
})
