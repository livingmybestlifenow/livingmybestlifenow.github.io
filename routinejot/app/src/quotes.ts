import data from './quotes.json'

export type PaceMode = 'gas' | 'brakes'

export type PaceQuote = {
  day: number
  id: string
  mode: PaceMode
  text: string
  author: string
  work: string
  url: string
}

type PacePrompt = { id: string; text: string }

const quotes = data.quotes as PaceQuote[]
const prompts = data.prompts as PacePrompt[]
const byDay = new Map(quotes.map((quote) => [quote.day, quote]))

export function isBibleVerse(quote: PaceQuote): boolean {
  const blob = `${quote.author} ${quote.work}`.toLowerCase()
  return blob.includes('kjv') || blob.includes('bible') || blob.includes('king james')
}

const secular: Record<PaceMode, PaceQuote[]> = {
  gas: quotes.filter((quote) => quote.mode === 'gas' && !isBibleVerse(quote)),
  brakes: quotes.filter((quote) => quote.mode === 'brakes' && !isBibleVerse(quote)),
}

/** Day of the year for a local YYYY-MM-DD. Day 366 reuses day 1. */
export function dayOfYear(iso: string): number {
  const [year, month, day] = iso.split('-').map(Number)
  if (!year || !month || !day) return 1
  const start = Date.UTC(year, 0, 1)
  const current = Date.UTC(year, month - 1, day)
  const number = Math.round((current - start) / 86_400_000) + 1
  if (number >= 366) return 1
  return Math.min(Math.max(number, 1), 365)
}

export function quoteForDay(day: number, includeBible: boolean): PaceQuote {
  const scheduled = byDay.get(day) ?? quotes[0]
  if (!scheduled) throw new Error('No quotes are bundled.')
  if (includeBible || !isBibleVerse(scheduled)) return scheduled
  const pool = secular[scheduled.mode]
  return pool[(day - 1) % pool.length] ?? scheduled
}

/** A reflection line on every 10th day. Null on the other days. */
export function reflectionForDay(day: number): string | null {
  if (day % 10 !== 0 || prompts.length === 0) return null
  return prompts[(Math.floor(day / 10) - 1) % prompts.length]?.text ?? null
}
