import { describe, expect, it } from 'vitest'
import { displayName, formatAuditTimestamp } from '../src/display'

describe('displayName', () => {
  it('maps known author IDs to display names', () => {
    expect(displayName('7e7f1d6f-bbe9-466e-b1b1-7b4c4c68a78a')).toBe('Annie')
    expect(displayName('04de887d-8cc1-4971-a2b8-b872762bc4ab')).toBe('Russell')
  })

  it('returns unknown author IDs unchanged', () => {
    expect(displayName('alice')).toBe('alice')
  })
})

describe('formatAuditTimestamp', () => {
  it('formats timestamps with local date and time fields', () => {
    const value = new Date(2027, 0, 1, 0, 0).toISOString()

    expect(formatAuditTimestamp(value)).toBe('Jan 1, 2027, 00:00')
  })

  it('pads the day and time fields', () => {
    const value = new Date(2027, 0, 2, 3, 4).toISOString()

    expect(formatAuditTimestamp(value)).toBe('Jan 2, 2027, 03:04')
  })

  it('returns invalid timestamps unchanged', () => {
    expect(formatAuditTimestamp('not-a-date')).toBe('not-a-date')
  })
})
