import { localDate } from './logic'
import type { Routine } from './types'

const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']

function icsText(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('\r\n', '\n').replaceAll('\n', '\\n').replaceAll(',', '\\,').replaceAll(';', '\\;')
}

function fold(line: string): string {
  if (line.length <= 73) return line
  const parts = [line.slice(0, 73)]
  let rest = line.slice(73)
  while (rest.length) {
    parts.push(` ${rest.slice(0, 72)}`)
    rest = rest.slice(72)
  }
  return parts.join('\r\n')
}

function stamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
}

function localStamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}T${pad(date.getHours())}${pad(date.getMinutes())}00`
}

function nextStart(days: number[], time: string, from: Date): Date | null {
  const [hour, minute] = time.split(':').map(Number)
  if (!Number.isFinite(hour) || !Number.isFinite(minute) || !days.length) return null
  for (let offset = 0; offset < 8; offset += 1) {
    const date = new Date(from.getFullYear(), from.getMonth(), from.getDate() + offset, hour, minute, 0, 0)
    if (!days.includes(date.getDay()) || date.getTime() <= from.getTime()) continue
    return date
  }
  return null
}

function description(routine: Routine): string {
  const lines = routine.steps.map((step, index) => {
    const bits = [`${index + 1}. ${step.label}`]
    if (step.cue) bits.push(step.cue)
    if (step.twoMinute) bits.push(`Two-minute version: ${step.twoMinute}`)
    return bits.join(' — ')
  })
  if (routine.cue) lines.unshift(routine.cue)
  lines.push('Reminder from RoutineJot. The calendar app rings; the planner itself cannot schedule a background alarm.')
  return lines.join('\n')
}

export function routinesToIcs(routines: Routine[], now = new Date()): string {
  const events: string[] = []
  for (const routine of routines) {
    if (!routine.time) continue
    const start = nextStart(routine.days, routine.time, now)
    if (!start) continue
    const byday = [...routine.days].sort((a, b) => a - b).map((day) => BYDAY[day]).filter(Boolean)
    const rule = byday.length >= 7 ? 'FREQ=DAILY' : `FREQ=WEEKLY;BYDAY=${byday.join(',')}`
    const body = [
      'BEGIN:VEVENT',
      `UID:routinejot-${routine.id}@routinejot`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART:${localStamp(start)}`,
      `RRULE:${rule}`,
      `SUMMARY:${icsText(routine.name || 'Routine')}`,
      `DESCRIPTION:${icsText(description(routine))}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${icsText(routine.name || 'Routine')}`,
      'TRIGGER:-PT0M',
      'END:VALARM',
      'END:VEVENT',
    ]
    events.push(body.map(fold).join('\r\n'))
  }
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//RoutineJot//Calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', ...events, 'END:VCALENDAR', ''].join('\r\n')
}

export function icsFilename(iso = localDate()): string {
  return `routinejot-routines-${iso}.ics`
}
