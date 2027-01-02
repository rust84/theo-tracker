import { describe, it, expect } from 'vitest'
import { wireEventSchema, eventBatchSchema, makeEvent } from '@theo/shared'

const validWire = { id: '7c9e1234-1234-4234-8234-123456789012', type: 'toilet', time: '2026-12-29T07:10:00.000Z',
  loggedAt: '2026-12-29T07:10:05.000Z', tombstoned: false,
  details: { kind: 'poo', place: 'outside' }, seq: 3, author: 'sub-alice', householdId: 'theo' }

describe('shared event schema', () => {
  it('accepts a valid wire event', () => expect(() => wireEventSchema.parse(validWire)).not.toThrow())
  it('preserves a valid correction link and rejects a non-UUID', () => {
    const replacesId = '7c9e1234-1234-4234-8234-123456789013'
    expect(wireEventSchema.parse({ ...validWire, replacesId }).replacesId).toBe(replacesId)
    expect(() => wireEventSchema.parse({ ...validWire, replacesId: 'not-a-uuid' })).toThrow()
  })
  it('accepts a walk wire event without details', () =>
    expect(() => wireEventSchema.parse({ ...validWire, type: 'walk', details: undefined })).not.toThrow())
  it('rejects an unknown place', () =>
    expect(() => wireEventSchema.parse({ ...validWire, details: { kind: 'poo', place: 'garden' } })).toThrow())
  it('rejects feed details on a toilet event', () =>
    expect(() => wireEventSchema.parse({ ...validWire, details: { amount: 'half scoop' } })).toThrow())
  it('rejects a batch without an events array', () =>
    expect(() => eventBatchSchema.parse({})).toThrow())
  it('rejects invalid UUID and datetime fields in a batch', () => {
    expect(() =>
      eventBatchSchema.parse({ events: [{ ...validWire, id: 'not-a-uuid' }] }),
    ).toThrow()
    expect(() =>
      eventBatchSchema.parse({ events: [{ ...validWire, time: 'not-a-date' }] }),
    ).toThrow()
  })
  it('makeEvent stamps time=loggedAt from now and generates an id', () => {
    const e = makeEvent('wake', undefined, new Date('2026-12-29T06:50:00Z'), () => 'fixed-id')
    expect(e).toMatchObject({ id: 'fixed-id', type: 'wake', tombstoned: false,
      time: '2026-12-29T06:50:00.000Z', loggedAt: '2026-12-29T06:50:00.000Z' })
  })
  it('accepts a sleep wire event without details', () =>
    expect(() => wireEventSchema.parse({ ...validWire, type: 'sleep', details: undefined })).not.toThrow())
  it('rejects details on a sleep event', () =>
    expect(() => wireEventSchema.parse({ ...validWire, type: 'sleep', details: { kind: 'poo', place: 'outside' } })).toThrow())
  it('makeEvent stamps a sleep event like a wake event', () => {
    const e = makeEvent('sleep', undefined, new Date('2027-01-02T06:50:00Z'), () => 'fixed-id')
    expect(e).toMatchObject({ id: 'fixed-id', type: 'sleep', tombstoned: false,
      time: '2027-01-02T06:50:00.000Z', loggedAt: '2027-01-02T06:50:00.000Z' })
  })
})
