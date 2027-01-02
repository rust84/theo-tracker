import type { StoredEvent } from '../src/db'
import { pooedToday, sleepState } from '../src/insights'
import { describe, expect, it } from 'vitest'

const now = new Date(2026, 11, 29, 8, 0)

function localTime(day: number, hour: number, minute: number): string {
  return new Date(2026, 11, day, hour, minute).toISOString()
}

function poo(overrides: Partial<StoredEvent> = {}): StoredEvent {
  return {
    id: '30000000-0000-4000-8000-000000000001',
    type: 'toilet',
    time: localTime(29, 0, 3),
    loggedAt: localTime(29, 0, 3),
    tombstoned: false,
    details: { kind: 'poo', place: 'outside' },
    ...overrides,
  }
}

const sleepEntry = (overrides: Partial<StoredEvent> = {}): StoredEvent => ({
  id: '31000000-0000-4000-8000-000000000001',
  type: 'sleep',
  time: localTime(29, 6, 0),
  loggedAt: localTime(29, 6, 0),
  tombstoned: false,
  ...overrides,
})
const wakeEntry = (overrides: Partial<StoredEvent> = {}): StoredEvent => ({
  ...sleepEntry({ id: '31000000-0000-4000-8000-000000000002', ...overrides }),
  type: 'wake',
})

describe('pooedToday', () => {
  it('poo at 00:03 today counts; poo at 23:58 yesterday does not', () => {
    const today = poo()
    const yesterday = poo({
      id: '30000000-0000-4000-8000-000000000002',
      time: localTime(28, 23, 58),
      loggedAt: localTime(28, 23, 58),
    })

    expect(pooedToday([today], now)).toBe(true)
    expect(pooedToday([yesterday], now)).toBe(false)
  })

  it('a tombstoned poo does not count', () => {
    expect(pooedToday([poo({ tombstoned: true })], now)).toBe(false)
  })

  it('only poo counts — pee today alone is false', () => {
    const pee = poo({
      details: { kind: 'pee', place: 'outside' },
    })

    expect(pooedToday([pee], now)).toBe(false)
  })
})

describe('sleepState', () => {
  it('is awake with no sleep or wake events', () => expect(sleepState([poo()])).toBe('awake'))
  it('is awake when the latest event is a wake', () =>
    expect(sleepState([sleepEntry(), wakeEntry({ time: localTime(29, 7, 0), loggedAt: localTime(29, 7, 0) })])).toBe('awake'))
  it('is asleep when the latest event is a sleep', () =>
    expect(sleepState([wakeEntry(), sleepEntry({ time: localTime(29, 7, 0), loggedAt: localTime(29, 7, 0) })])).toBe('asleep'))
  it('ignores tombstoned events', () => expect(sleepState([sleepEntry({ tombstoned: true })])).toBe('awake'))
  it('uses event time, not array order', () => {
    expect(sleepState([wakeEntry({ time: localTime(29, 7, 0), loggedAt: localTime(29, 7, 0) }), sleepEntry()])).toBe('awake')
    expect(sleepState([sleepEntry({ time: localTime(29, 7, 0), loggedAt: localTime(29, 7, 0) }), wakeEntry()])).toBe('asleep')
  })
})
