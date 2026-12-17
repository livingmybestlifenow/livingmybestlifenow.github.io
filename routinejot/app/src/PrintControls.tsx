import { useState } from 'react'
import { localDate } from './logic'
import { datesInRange, PRINT_RANGE_LIMIT, requestPrint, type PrintRequest } from './print'
import { useStore } from './store'
import { canPrint, type PrintKind } from './tiers'

const LOCKED = 'This printout is part of Pro. The day page stays free. Turn Pro on in More to try it. Nothing is charged.'

export function PrintButton({ kind, label, request, testId }: { kind: PrintKind; label: string; request: PrintRequest; testId: string }) {
  const pro = useStore().settings.pro
  const [note, setNote] = useState<string | null>(null)
  const allowed = canPrint(pro, kind)
  return (
    <div className="grid gap-2">
      <button
        type="button"
        data-testid={testId}
        className="min-h-12 rounded-2xl border border-line bg-paper px-4 text-sm font-semibold text-cream"
        onClick={() => {
          if (!allowed) {
            setNote(LOCKED)
            return
          }
          setNote(null)
          requestPrint(request)
        }}
      >
        {label}
      </button>
      {note ? (
        <p role="status" data-testid="print-locked" className="text-sm leading-relaxed text-mist">
          {note}
        </p>
      ) : null}
    </div>
  )
}

export function DayPrintControls({ date }: { date: string }) {
  return (
    <div className="grid gap-3">
      <PrintButton kind="day" label="Print this day" testId="print-day" request={{ kind: 'day', date }} />
      <PrintRangeForm />
    </div>
  )
}

export function PrintRangeForm() {
  const pro = useStore().settings.pro
  const today = localDate()
  const [start, setStart] = useState(today)
  const [end, setEnd] = useState(today)
  const [note, setNote] = useState<string | null>(null)

  function printRange() {
    if (!canPrint(pro, 'range')) {
      setNote(LOCKED)
      return
    }
    const dates = datesInRange(start, end)
    if (!dates.length) {
      setNote('Pick a start and an end.')
      return
    }
    if (dates.length > PRINT_RANGE_LIMIT) {
      setNote(`Print up to ${PRINT_RANGE_LIMIT} days at a time.`)
      return
    }
    setNote(null)
    requestPrint({ kind: 'range', start, end })
  }

  return (
    <details className="rounded-2xl border border-line p-3">
      <summary className="min-h-12 cursor-pointer font-semibold">Print several days</summary>
      <div className="mt-3 grid gap-2">
        <label className="grid gap-1">
          <span className="text-sm font-semibold text-mist">From</span>
          <input data-testid="print-range-start" className="field" type="date" value={start} onChange={(event) => setStart(event.target.value)} />
        </label>
        <label className="grid gap-1">
          <span className="text-sm font-semibold text-mist">Through</span>
          <input data-testid="print-range-end" className="field" type="date" value={end} onChange={(event) => setEnd(event.target.value)} />
        </label>
        <button type="button" data-testid="print-range" className="min-h-12 rounded-2xl border border-line bg-paper px-4 text-sm font-semibold text-cream" onClick={printRange}>
          Print these days
        </button>
        <p className="text-sm leading-relaxed text-mist">Up to {PRINT_RANGE_LIMIT} days. Each day starts on its own page.</p>
        {note ? (
          <p role="status" data-testid="print-locked" className="text-sm leading-relaxed text-mist">
            {note}
          </p>
        ) : null}
      </div>
    </details>
  )
}
