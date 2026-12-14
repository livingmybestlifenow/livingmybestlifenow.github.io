import { describe, expect, it } from 'vitest'
import { rangeTooLong } from './screens/PrintDocument'
import { canPrint, PRINT_VIEWS } from './tiers'

describe('print tiers', () => {
  it('keeps the daily page free and the other views on Pro', () => {
    expect(PRINT_VIEWS.day.free).toBe(true)
    expect(canPrint(false, 'day')).toBe(true)
    for (const view of ['week', 'plan', 'routines', 'range'] as const) {
      expect(PRINT_VIEWS[view].free).toBe(false)
      expect(canPrint(false, view)).toBe(false)
      expect(canPrint(true, view)).toBe(true)
    }
  })

  it('limits a date range to 62 days', () => {
    expect(rangeTooLong('2026-12-01', '2026-12-14')).toBe(false)
    expect(rangeTooLong('2026-12-01', '2027-03-01')).toBe(true)
  })
})
