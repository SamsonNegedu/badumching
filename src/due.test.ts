import { describe, expect, it } from 'vitest'
import { formatDue, isOverdue, parseDue, withDue } from './due'

describe('due', () => {
  it('reads a date, or a date with a time', () => {
    expect(parseDue('2027-01-12')).toBe('2027-01-12')
    expect(parseDue('2027-01-12T9:05')).toBe('2027-01-12T09:05')
    expect(parseDue('2027-01-12 14:30')).toBe('2027-01-12T14:30')
    expect(parseDue('2027-02-30')).toBeUndefined()
    expect(parseDue('2027-01-12T25:00')).toBeUndefined()
    expect(parseDue('12 Jan')).toBeUndefined()
  })

  it('is overdue once the day, or the time, has passed', () => {
    const now = new Date(2027, 0, 12, 10, 0)
    expect(isOverdue('2027-01-12', now)).toBe(false)
    expect(isOverdue('2027-01-11', now)).toBe(true)
    expect(isOverdue('2027-01-12T09:30', now)).toBe(true)
    expect(isOverdue('2027-01-12T10:30', now)).toBe(false)
  })

  it('shows the time when there is one, and edits day and time apart', () => {
    expect(formatDue('2027-01-12T09:30')).toMatch(/09:30$/)
    expect(formatDue('2027-01-12')).not.toMatch(/:/)
    expect(withDue('2027-01-12', '09:30')).toBe('2027-01-12T09:30')
    expect(withDue('2027-01-12', '')).toBe('2027-01-12')
    expect(withDue('', '09:30')).toBeUndefined()
  })
})
