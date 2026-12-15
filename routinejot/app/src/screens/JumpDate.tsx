import { useEffect, useId, useRef, useState } from 'react'
import { formatMonthDay, formatWeekdayLong } from '../format'
import { addDays, addMonths, addYears, localDate, parseTypedDate } from '../logic'

export function JumpDate({ date, onJump }: { date: string; onJump: (next: string) => void }) {
  const [open, setOpen] = useState(false)
  const today = localDate()
  const viewingToday = date === today

  return (
    <>
      <h1 className="min-w-0 text-center">
      <button
        type="button"
        data-testid="jump-date"
        aria-label="Jump to date"
        aria-expanded={open}
        className="min-h-12 min-w-0 rounded-2xl px-2 text-center"
        onClick={() => setOpen(true)}
      >
        <span className="block text-sm font-semibold text-mist">{formatWeekdayLong(date)}</span>
        <span className="block text-2xl font-semibold leading-tight tracking-tight underline decoration-line underline-offset-4" data-testid="today-date" data-date={date}>
          {formatMonthDay(date)} ▾
        </span>
        {viewingToday ? <span className="block text-sm text-mist">Today</span> : null}
      </button>
      </h1>
      {open ? <JumpPanel date={date} today={today} onJump={onJump} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

function JumpPanel({
  date,
  today,
  onJump,
  onClose,
}: {
  date: string
  today: string
  onJump: (next: string) => void
  onClose: () => void
}) {
  const titleId = useId()
  const [draft, setDraft] = useState(date)
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string | null>(null)
  const pushed = useRef(false)
  const sheet = useRef<HTMLDivElement>(null)

  function close() {
    if (pushed.current) {
      pushed.current = false
      history.back()
    }
    onClose()
  }

  function go(next: string) {
    onJump(next)
    close()
  }

  function applyTyped() {
    if (!typed.trim()) {
      go(draft)
      return
    }
    const parsed = parseTypedDate(typed)
    if (!parsed) {
      setError('That date is not on the calendar. Try 2026-12-15 or 12/15/2026.')
      return
    }
    go(parsed)
  }

  useEffect(() => {
    history.pushState({ routinejotJump: 1 }, '')
    pushed.current = true
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    const onPop = () => {
      pushed.current = false
      onClose()
    }
    const fit = () => {
      const node = sheet.current
      const viewport = window.visualViewport
      if (!node || !viewport) return
      const covered = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
      node.style.marginBottom = `${covered}px`
      node.style.maxHeight = `${Math.max(280, viewport.height - 24)}px`
    }
    fit()
    window.addEventListener('keydown', onKey)
    window.addEventListener('popstate', onPop)
    window.visualViewport?.addEventListener('resize', fit)
    window.visualViewport?.addEventListener('scroll', fit)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('popstate', onPop)
      window.visualViewport?.removeEventListener('resize', fit)
      window.visualViewport?.removeEventListener('scroll', fit)
    }
  }, [])

  return (
    <div className="fixed inset-0 z-30 grid items-end justify-items-center p-3 sm:items-center" role="presentation">
      <button type="button" className="jump-backdrop absolute inset-0" aria-label="Close date jump" data-testid="jump-backdrop" onClick={close} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="jump-panel"
        ref={sheet}
        className="page relative z-10 grid max-h-[85dvh] w-full max-w-md gap-3 overflow-y-auto p-4"
      >
        <h2 id={titleId} className="text-xl font-semibold">
          Jump to a date
        </h2>
        <p className="text-sm font-semibold text-mist" data-testid="jump-live">
          {formatWeekdayLong(draft)} {formatMonthDay(draft)}
        </p>
        <Stepper label="Day" onEarlier={() => setDraft(addDays(draft, -1))} onLater={() => setDraft(addDays(draft, 1))} />
        <Stepper label="Month" onEarlier={() => setDraft(addMonths(draft, -1))} onLater={() => setDraft(addMonths(draft, 1))} />
        <Stepper label="Year" onEarlier={() => setDraft(addYears(draft, -1))} onLater={() => setDraft(addYears(draft, 1))} />
        <label className="grid gap-2">
          <span className="text-sm font-semibold text-mist">Pick a date</span>
          <input
            data-testid="jump-native"
            className="field"
            type="date"
            value={draft}
            onChange={(event) => {
              const parsed = parseTypedDate(event.target.value)
              if (parsed) {
                setDraft(parsed)
                setTyped('')
                setError(null)
              }
            }}
          />
        </label>
        <label className="grid gap-2">
          <span className="text-sm font-semibold text-mist">Or type a date</span>
          <input
            data-testid="jump-typed"
            className="field"
            inputMode="numeric"
            placeholder="2026-12-15 or 12/15/2026"
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value)
              setError(null)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                applyTyped()
              }
            }}
          />
        </label>
        {error ? (
          <p role="alert" className="text-sm text-bad" data-testid="jump-error">
            {error}
          </p>
        ) : null}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" data-testid="jump-today" className="min-h-12 rounded-2xl border border-line bg-paper font-semibold text-cream" onClick={() => go(today)}>
            Today
          </button>
          <button type="button" data-testid="jump-go" className="min-h-12 rounded-2xl fill-accent font-semibold" onClick={applyTyped}>
            Go
          </button>
        </div>
      </div>
    </div>
  )
}

function Stepper({ label, onEarlier, onLater }: { label: string; onEarlier: () => void; onLater: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="font-semibold">{label}</span>
      <div className="flex gap-2">
        <button type="button" data-testid={`jump-${label.toLowerCase()}-earlier`} className="min-h-12 min-w-12 rounded-2xl border border-line bg-paper text-lg font-semibold text-cream" aria-label={`${label} earlier`} onClick={onEarlier}>
          −
        </button>
        <button type="button" data-testid={`jump-${label.toLowerCase()}-later`} className="min-h-12 min-w-12 rounded-2xl border border-line bg-paper text-lg font-semibold text-cream" aria-label={`${label} later`} onClick={onLater}>
          +
        </button>
      </div>
    </div>
  )
}
