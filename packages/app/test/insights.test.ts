import type { StoredEvent } from '../src/db'
import { pooedToday } from '../src/insights'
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
