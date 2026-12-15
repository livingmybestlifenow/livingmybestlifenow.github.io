import { describe, expect, it } from 'vitest'
import data from './quotes.json'
import { dayOfYear, isBibleVerse, quoteForDay, reflectionForDay, type PaceQuote } from './quotes'

const quotes = data.quotes as PaceQuote[]
const banned = ['atomic habits', 'franklin planner', 'franklincovey', '7 habits']

describe('daily quote', () => {
  it('keeps odd days on gas and even days on brakes', () => {
    expect(quotes).toHaveLength(365)
    for (const quote of quotes) {
      expect(quote.mode).toBe(quote.day % 2 === 1 ? 'gas' : 'brakes')
    }
  })

  it('reuses day 1 on day 366 and skips King James lines without changing the mode', () => {
    expect(dayOfYear('2024-12-31')).toBe(1)
    expect(dayOfYear('2026-01-01')).toBe(1)
    const verse = quotes.find((quote) => isBibleVerse(quote))
    expect(verse).toBeTruthy()
    const swapped = quoteForDay(verse!.day, false)
    expect(isBibleVerse(swapped)).toBe(false)
    expect(swapped.mode).toBe(verse!.mode)
    expect(quoteForDay(verse!.day, false).id).toBe(swapped.id)
    expect(quoteForDay(verse!.day, true).id).toBe(verse!.id)
  })

  it('shows a reflection only on every 10th day', () => {
    expect(reflectionForDay(9)).toBeNull()
    expect(reflectionForDay(10)).toBeTruthy()
    expect(reflectionForDay(20)).not.toBe(reflectionForDay(10))
  })

  it('does not use the banned planner names', () => {
    const blob = JSON.stringify(data).toLowerCase()
    for (const name of banned) expect(blob).not.toContain(name)
  })
})
