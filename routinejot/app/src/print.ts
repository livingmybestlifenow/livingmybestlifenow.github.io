import { flushSync } from 'react-dom'
import { addDays } from './logic'

export const PRINT_RANGE_LIMIT = 14

export type PrintRequest =
  | { kind: 'day'; date: string }
  | { kind: 'week'; weekStart: string }
  | { kind: 'plan' }
  | { kind: 'routines' }
  | { kind: 'range'; start: string; end: string }

const ISO = /^\d{4}-\d{2}-\d{2}$/

let current: PrintRequest | null = null
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

export function subscribePrint(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getPrintRequest(): PrintRequest | null {
  return current
}

export function setPrintRequest(next: PrintRequest | null) {
  current = next
  emit()
}

export function requestPrint(next: PrintRequest) {
  flushSync(() => setPrintRequest(next))
  window.print()
}

/** Inclusive. One past the limit means the range is too long to print. */
export function datesInRange(start: string, end: string): string[] {
  if (!ISO.test(start) || !ISO.test(end)) return []
  const first = start <= end ? start : end
  const last = start <= end ? end : start
  const dates: string[] = []
  let cursor = first
  while (cursor <= last && dates.length <= PRINT_RANGE_LIMIT) {
    dates.push(cursor)
    const next = addDays(cursor, 1)
    if (next <= cursor) break
    cursor = next
  }
  return dates
}
