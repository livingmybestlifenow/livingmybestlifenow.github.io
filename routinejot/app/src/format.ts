export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function formatTimer(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const minutes = Math.floor(total / 60)
  const rest = total % 60
  return `${minutes}:${String(rest).padStart(2, '0')}`
}

const MINUTES_IN_DAY = 24 * 60

export function clockMinutes(hhmm: string | null | undefined): number | null {
  if (!hhmm) return null
  const match = /^(\d{1,2}):(\d{2})/.exec(hhmm.trim())
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 23 || minute > 59) return null
  return hour * 60 + minute
}

export function formatMinuteOfDay(minutes: number, locale?: string): string {
  const wrapped = ((Math.round(minutes) % MINUTES_IN_DAY) + MINUTES_IN_DAY) % MINUTES_IN_DAY
  const date = new Date(2026, 0, 1, Math.floor(wrapped / 60), wrapped % 60)
  return date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
}

export type StepClock = { minutes: number; label: string }

export function routineClock(
  start: string | null | undefined,
  steps: { minutes: number | null }[],
  locale?: string,
): { steps: StepClock[]; summary: string | null; totalMinutes: number } {
  const origin = clockMinutes(start)
  let cursor = origin ?? 0
  let totalMinutes = 0
  const rows = steps.map((step) => {
    const minutes = step.minutes != null && step.minutes > 0 ? Math.round(step.minutes) : 0
    const startMin = origin == null ? null : cursor
    cursor += minutes
    totalMinutes += minutes
    let label = ''
    if (startMin != null) {
      const startText = formatMinuteOfDay(startMin, locale)
      label = minutes > 0 ? `${startText} to ${formatMinuteOfDay(startMin + minutes, locale)}` : startText
    } else if (minutes > 0) {
      label = `${minutes} min`
    }
    return { minutes, label }
  })
  let summary: string | null = null
  if (origin != null) {
    const done = formatMinuteOfDay(origin + totalMinutes, locale)
    summary = totalMinutes > 0 ? `Done around ${done} · ${totalMinutes} min` : `Done around ${done}`
  } else if (totalMinutes > 0) {
    summary = `${totalMinutes} min`
  }
  return { steps: rows, summary, totalMinutes }
}

export function formatClock(hhmm: string): string {
  const [hourRaw, minuteRaw] = hhmm.split(':')
  const hour = Number(hourRaw)
  const minute = Number(minuteRaw)
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return hhmm
  const suffix = hour >= 12 ? 'PM' : 'AM'
  const shown = hour % 12 || 12
  return `${shown}:${String(minute).padStart(2, '0')} ${suffix}`
}

export function formatShortDate(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number)
  if (!year || !month || !day) return iso
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function formatWeekday(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number)
  if (!year || !month || !day) return iso
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { weekday: 'short' })
}

export function formatWeekdayLong(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number)
  if (!year || !month || !day) return iso
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { weekday: 'long' })
}

export function formatMonthDay(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number)
  if (!year || !month || !day) return iso
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })
}
