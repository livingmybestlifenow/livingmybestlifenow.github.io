import { describe, expect, it } from 'vitest'
import { datesInRange, PRINT_RANGE_LIMIT } from './print'
import { canPrint, FREE_PRINT_KIND, PRO_PRINT_KINDS } from './tiers'

describe('print entitlements', () => {
  it('keeps the day page free and the longer printouts on Pro', () => {
    expect(FREE_PRINT_KIND).toBe('day')
    expect([...PRO_PRINT_KINDS]).toEqual(['week', 'plan', 'routines', 'range'])
    expect(canPrint(false, 'day')).toBe(true)
    expect(canPrint(false, 'week')).toBe(false)
    expect(canPrint(false, 'plan')).toBe(false)
    expect(canPrint(false, 'routines')).toBe(false)
    expect(canPrint(false, 'range')).toBe(false)
    expect(canPrint(true, 'week')).toBe(true)
    expect(canPrint(true, 'range')).toBe(true)
    expect(canPrint(true, 'poster')).toBe(false)
  })

  it('lists inclusive dates and flags a range past the cap', () => {
    expect(datesInRange('2026-12-14', '2026-12-14')).toEqual(['2026-12-14'])
    expect(datesInRange('2026-12-16', '2026-12-14')).toEqual(['2026-12-14', '2026-12-15', '2026-12-16'])
    expect(datesInRange('2026-12-01', '2026-12-14')).toHaveLength(PRINT_RANGE_LIMIT)
    expect(datesInRange('2026-12-01', '2026-12-15').length).toBe(PRINT_RANGE_LIMIT + 1)
    expect(datesInRange('nope', '2026-12-14')).toEqual([])
  })
})
