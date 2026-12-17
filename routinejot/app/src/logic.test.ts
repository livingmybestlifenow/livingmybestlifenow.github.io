import { describe, expect, it } from 'vitest'
import { parseBackup, exportBackup } from './backup'
import { boundedNote, FREE_NOTE_CHAR_LIMIT, PRO_FLAGS } from './tiers'
import { snapshotToCsv } from './csv'
import { routineClock } from './format'
import { routinesToIcs } from './ics'
import {
  addDays,
  addMonths,
  addYears,
  parseTypedDate,
  assertRoutineSave,
  chainCue,
  cleanPlace,
  cuePhrase,
  cuePicks,
  fillCueBlank,
  consistency,
  consistencyLabel,
  cueForSave,
  editorCue,
  identitySentence,
  localDate,
  missCopy,
  missState,
  moveTaskToDate,
  nextBracket,
  nextRank,
  plannedDates,
  priorityCode,
  routineFromDraft,
  ROUTINE_CUE_TEMPLATE,
  STEP_CUE_TEMPLATE,
  editorRoutineCue,
  sortTasks,
  weekStart,
} from './logic'
import { canAddRoutine, canTrackHabit, FREE_HABIT_LIMIT, FREE_ROUTINE_LIMIT } from './tiers'
import { DEFAULT_SETTINGS, type Completion, type Routine, type Snapshot, type Task } from './types'

const created = Date.parse('2026-01-01T12:00:00')

function routine(days: number[] = [0, 1, 2, 3, 4, 5, 6], when = created): Routine {
  return {
    id: 'morning',
    name: 'Morning',
    time: '07:00',
    cue: 'After I get up',
    days,
    pillarId: 'health',
    goalId: 'walk',
    steps: [
      { id: 'bed', label: 'Make the bed', minutes: 2, twoMinute: 'Straighten the blanket.', cue: '', tracked: true },
      { id: 'quiet', label: 'A quiet minute', minutes: 2, twoMinute: 'Three breaths.', cue: 'After I make the bed, I will sit', tracked: true },
    ],
    order: 0,
    createdAt: when,
    updatedAt: when,
  }
}

function done(dates: string[], stepId = 'bed'): Completion[] {
  return dates.map((date) => ({
    id: `${date}|morning|${stepId}`,
    date,
    routineId: 'morning',
    stepId,
    done: true,
    at: 1,
  }))
}

function task(partial: Partial<Task> & Pick<Task, 'id' | 'title' | 'priority' | 'rank'>): Task {
  return {
    status: 'open',
    date: '2026-12-14',
    pillarId: null,
    goalId: null,
    delegate: '',
    forwardedFrom: null,
    createdAt: 1,
    updatedAt: 1,
    ...partial,
  }
}

describe('jumping dates', () => {
  it('clamps the day when the month is shorter', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29')
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28')
    expect(addMonths('2026-01-15', 1)).toBe('2026-02-15')
  })

  it('clamps Feb 29 when the year is not a leap year', () => {
    expect(addYears('2024-02-29', 1)).toBe('2025-02-28')
    expect(addYears('2024-02-29', 4)).toBe('2028-02-29')
    expect(addYears('2026-12-15', -1)).toBe('2025-12-15')
  })

  it('accepts a real calendar day and rejects one that does not exist', () => {
    expect(parseTypedDate('2026-12-15')).toBe('2026-12-15')
    expect(parseTypedDate('1/5/2026')).toBe('2026-01-05')
    expect(parseTypedDate('2024-02-29')).toBe('2024-02-29')
    expect(parseTypedDate('2026-02-29')).toBeNull()
    expect(parseTypedDate('02/31/2026')).toBeNull()
    expect(parseTypedDate('soon')).toBeNull()
    expect(parseTypedDate('')).toBeNull()
  })
})

describe('priorities and forwarding', () => {
  it('numbers tasks A1, A2, B1 inside a day', () => {
    const tasks = [
      task({ id: '1', title: 'Call', priority: 'A', rank: 1 }),
      task({ id: '2', title: 'File', priority: 'A', rank: 2 }),
      task({ id: '3', title: 'Water', priority: 'B', rank: 1 }),
    ]
    expect(sortTasks(tasks).map((item) => priorityCode(item.priority, item.rank))).toEqual(['A1', 'A2', 'B1'])
    expect(nextRank(tasks, '2026-12-14', 'A')).toBe(3)
    expect(nextRank(tasks, '2026-12-15', 'A')).toBe(1)
  })

  it('moves a task onto the chosen day and remembers where it came from', () => {
    const tasks = [
      task({ id: '1', title: 'Call', priority: 'A', rank: 1 }),
      task({ id: '2', title: 'File', priority: 'A', rank: 2 }),
      task({ id: '3', title: 'Already', priority: 'A', rank: 1, date: '2026-12-15' }),
    ]
    const moved = moveTaskToDate(tasks, '1', '2026-12-15', 50)
    const call = moved.find((item) => item.id === '1')
    expect(call?.date).toBe('2026-12-15')
    expect(call?.forwardedFrom).toBe('2026-12-14')
    expect(call?.status).toBe('open')
    expect(moved.filter((item) => item.date === '2026-12-14').map((item) => item.title)).toEqual(['File'])
    expect(priorityCode(call!.priority, call!.rank)).toBe('A2')
    expect(moved.find((item) => item.id === '2')?.rank).toBe(1)
  })
})

describe('consistency', () => {
  it('counts done days in the last 30 without resetting to zero after one miss', () => {
    const today = '2026-02-01'
    const planned = plannedDates([0, 1, 2, 3, 4, 5, 6], addDays(today, -29), today, '2026-01-01')
    expect(planned).toHaveLength(30)
    const hit = planned.filter((_, index) => index % 30 < 22)
    expect(hit).toHaveLength(22)
    const stat = consistency(routine(), 'bed', done(hit), today)
    expect(stat).toEqual({ done: 22, planned: 30, daily: true })
    expect(consistencyLabel(stat)).toBe('Done 22 of the last 30 days')
  })

  it('uses a gentle never-miss-twice signal', () => {
    const item = routine()
    const today = '2026-02-01'
    expect(missState(item, 'bed', [], today)).toBe('twice')
    expect(missCopy('twice')).toMatch(/Two planned days/)
    const yesterday = addDays(today, -1)
    const before = addDays(today, -2)
    expect(missState(item, 'bed', done([before]), today)).toBe('once')
    expect(missCopy('once')).toMatch(/Today still counts/)
    expect(missState(item, 'bed', done([yesterday, today]), today)).toBe('clear')
    expect(missState(item, 'bed', done([today]), today)).toBe('recovered')
    expect(missCopy('recovered')).toMatch(/came back/)
  })

  it('does not count days before the routine existed', () => {
    const when = Date.parse('2026-12-14T09:00:00')
    const today = localDate(when)
    const stat = consistency(routine([0, 1, 2, 3, 4, 5, 6], when), 'bed', [], today)
    expect(stat.planned).toBe(1)
    expect(consistencyLabel(stat)).toBe('Done 0 of the last 1 days')
  })

  it('phrases partial weeks as planned days', () => {
    const item = routine([1, 3, 5], Date.parse('2026-11-01T09:00:00'))
    const stat = consistency(item, 'bed', [], '2026-12-14')
    expect(stat.daily).toBe(false)
    expect(stat.planned).toBeGreaterThan(0)
    expect(consistencyLabel(stat)).toMatch(/days it was planned/)
  })
})

describe('plan helpers', () => {
  it('starts the week on Monday', () => {
    expect(weekStart('2026-12-14')).toBe('2026-12-14')
    expect(weekStart('2026-12-13')).toBe('2026-12-07')
    expect(weekStart('2026-12-20')).toBe('2026-12-14')
  })

  it('builds a stacking cue and an identity sentence', () => {
    expect(chainCue('make the bed', 'sit for a quiet minute')).toBe('After I make the bed, I will sit for a quiet minute')
    expect(identitySentence('I am the kind of person who makes the bed')).toBe('I am the kind of person who makes the bed')
    expect(identitySentence('makes the bed')).toBe('I am the kind of person who makes the bed')
  })
})

describe('free limits', () => {
  it('keeps the caps in one place', () => {
    expect(FREE_ROUTINE_LIMIT).toBe(3)
    expect(FREE_HABIT_LIMIT).toBe(5)
    expect(canAddRoutine(false, 2)).toBe(true)
    expect(canAddRoutine(false, 3)).toBe(false)
    expect(canAddRoutine(true, 9)).toBe(true)
    expect(canTrackHabit(false, 4)).toBe(true)
    expect(canTrackHabit(false, 5)).toBe(false)
  })

  it('rejects a fourth routine and a sixth tracked habit on free', () => {
    const existing = [routine(), routine(), routine()]
    expect(() => assertRoutineSave(false, existing, routine(), true)).toThrow(/3 routines/)
    const crowded = routine()
    crowded.steps = Array.from({ length: 6 }, (_, index) => ({
      id: `s${index}`,
      label: `Step ${index}`,
      minutes: null,
      twoMinute: '',
      cue: '',
      tracked: true,
    }))
    expect(() => assertRoutineSave(false, [], crowded, true)).toThrow(/5 tracked habits/)
    expect(() => assertRoutineSave(true, existing, crowded, true)).not.toThrow()
  })
})

describe('export', () => {
  const snapshot: Snapshot = {
    pillars: [{ id: 'health', name: 'Health', value: 'Care for the body', order: 0, createdAt: 1 }],
    goals: [{ id: 'walk', pillarId: 'health', text: 'Walk most days', targetDate: '2026-12-31', order: 0, createdAt: 1 }],
    identities: [],
    routines: [routine()],
    tasks: [task({ id: '1', title: 'Call the "shop"', priority: 'A', rank: 1 })],
    notes: [{ date: '2026-12-14', text: 'Market', updatedAt: 1 }],
    completions: done(['2026-12-14']),
    weeks: [],
    settings: { ...DEFAULT_SETTINGS, onboarded: true },
  }

  it('writes a csv with tasks, routines, and completions', () => {
    const csv = snapshotToCsv(snapshot)
    expect(csv).toContain('Call the ""shop""')
    expect(csv).toContain('Make the bed')
    expect(csv).toContain('Health')
    expect(csv.split('\r\n').some((line) => line.startsWith('completion,'))).toBe(true)
  })

  it('round-trips a json backup and rejects anything else', () => {
    const raw = exportBackup(snapshot, '2026-12-14T00:00:00.000Z')
    const parsed = parseBackup(raw)
    expect(parsed.tasks[0]?.title).toBe('Call the "shop"')
    expect(parsed.routines[0]?.steps).toHaveLength(2)
    expect(parsed.settings.onboarded).toBe(true)
    expect(() => parseBackup('{"hello":1}')).toThrow(/not a RoutineJot backup/)
    expect(() => parseBackup('not json')).toThrow(/not a RoutineJot backup/)
  })

  it('keeps a known screen and drops a broken one', () => {
    expect(cleanPlace({ tab: 'plan', overlay: 'routine', routineId: 'morning', date: '2026-12-14' }, '2026-12-15')).toEqual({
      tab: 'plan',
      overlay: 'routine',
      routineId: 'morning',
      date: '2026-12-14',
    })
    expect(cleanPlace({ tab: 'nope', overlay: 'routine', date: 'yesterday' }, '2026-12-15')).toEqual({
      tab: 'today',
      overlay: 'routine',
      routineId: null,
      date: '2026-12-15',
    })
    expect(routineFromDraft({ id: 'morning', name: 'Morning stretch', steps: [] })?.name).toBe('Morning stretch')
    expect(routineFromDraft({ name: 'Morning' })).toBeNull()
  })

  it('builds a recurring calendar event with an alarm', () => {
    const ics = routinesToIcs([routine()], new Date(2026, 11, 14, 12, 0, 0))
    expect(ics).toContain('BEGIN:VEVENT')
    expect(ics).toContain('SUMMARY:Morning')
    expect(ics).toContain('RRULE:FREQ=DAILY')
    expect(ics).toContain('BEGIN:VALARM')
    expect(ics).toContain('TRIGGER:-PT0M')
    expect(ics).toContain('DTSTART:20261215T070000')
  })

  it('exports a long note in csv and json without cutting it', () => {
    const text = `Line one, "quoted"\n${'n'.repeat(800)}`
    const withNote: Snapshot = { ...snapshot, notes: [{ date: '2026-12-14', text, updatedAt: 1 }] }
    const csv = snapshotToCsv(withNote)
    expect(csv).toContain('n'.repeat(800))
    expect(csv).toContain('Line one, ""quoted""')
    const parsed = parseBackup(exportBackup(withNote, '2026-12-14T00:00:00.000Z'))
    expect(parsed.notes[0]?.text).toBe(text)
  })
})

describe('free tier', () => {
  it('keeps the calendar file off the Pro list', () => {
    expect(Object.keys(PRO_FLAGS)).not.toContain('calendarExport')
  })

  it('stops a free note at 500 characters and does not cut a longer one', () => {
    const long = 'n'.repeat(800)
    expect(FREE_NOTE_CHAR_LIMIT).toBe(500)
    expect(boundedNote(false, '', 'x'.repeat(600))).toHaveLength(500)
    expect(boundedNote(false, 'hello', 'hello')).toBe('hello')
    expect(boundedNote(false, long, `Z${long}`)).toBe(long)
    expect(boundedNote(false, long, long.slice(0, 620))).toHaveLength(620)
    expect(boundedNote(false, long, 'short')).toBe('short')
    expect(boundedNote(true, '', 'x'.repeat(900))).toHaveLength(900)
  })
})

describe('step cue template', () => {
  it('does not save the untouched sentence and keeps a real cue', () => {
    expect(cueForSave(STEP_CUE_TEMPLATE)).toBe('')
    expect(cueForSave(`  ${STEP_CUE_TEMPLATE}  `)).toBe('')
    expect(cueForSave('After I pour coffee, I will stretch at 7:00 in the kitchen')).toBe('After I pour coffee, I will stretch at 7:00 in the kitchen')
    expect(editorCue('')).toBe(STEP_CUE_TEMPLATE)
    expect(editorCue('After I make the bed, I will sit for a quiet minute')).toBe('After I make the bed, I will sit for a quiet minute')
    expect(cueForSave(ROUTINE_CUE_TEMPLATE)).toBe('')
    expect(editorRoutineCue('')).toBe(ROUTINE_CUE_TEMPLATE)
    expect(editorRoutineCue('After I get up')).toBe('After I get up')
  })

  it('selects the next bracket', () => {
    expect(nextBracket(STEP_CUE_TEMPLATE, 0)).toEqual({ start: 8, end: 23 })
    const time = STEP_CUE_TEMPLATE.indexOf('[time]')
    expect(nextBracket(STEP_CUE_TEMPLATE, time + 2)?.start).toBe(time)
  })

  it('fills the current habit from the previous step and leaves the sentence as text', () => {
    expect(cuePhrase('Pray')).toBe('pray')
    expect(cuePhrase('Make the bed')).toBe('make the bed')
    expect(fillCueBlank(STEP_CUE_TEMPLATE, 'current habit', 'pray')).toBe('After I pray, I will [this] at [time] in [place]')
    const steps = [
      { id: 'pray', label: 'Pray' },
      { id: 'stretch', label: 'Stretch' },
      { id: 'read', label: '' },
    ]
    const picks = cuePicks(steps, 2, [{ id: 'walk', label: 'Walk' }])
    expect(picks.map((pick) => pick.group)).toEqual(['suggestion', 'earlier', 'other'])
    expect(picks[0]).toMatchObject({ name: 'Stretch', phrase: 'stretch' })
    expect(picks[1]).toMatchObject({ name: 'Pray', phrase: 'pray' })
    expect(picks[2]).toMatchObject({ name: 'Walk', phrase: 'walk' })
    expect(cuePicks(steps, 0, [])).toEqual([])
  })
})

describe('running step times', () => {
  const tidy = (text: string) => text.replace(/\u202f/g, ' ')

  it('rolls minutes forward from the routine start, including midnight', () => {
    const clock = routineClock('05:00', [{ minutes: 5 }, { minutes: null }, { minutes: 10 }], 'en-US')
    expect(clock.steps.map((step) => tidy(step.label))).toEqual(['5:00 AM to 5:05 AM', '5:05 AM', '5:05 AM to 5:15 AM'])
    expect(tidy(clock.summary ?? '')).toBe('Done around 5:15 AM · 15 min')
    const late = routineClock('23:50', [{ minutes: 20 }], 'en-US')
    expect(tidy(late.steps[0]?.label ?? '')).toBe('11:50 PM to 12:10 AM')
    expect(tidy(late.summary ?? '')).toBe('Done around 12:10 AM · 20 min')
  })

  it('shows durations when the routine has no start time', () => {
    const clock = routineClock(null, [{ minutes: 5 }, { minutes: null }], 'en-US')
    expect(clock.steps.map((step) => step.label)).toEqual(['5 min', ''])
    expect(clock.summary).toBe('5 min')
    expect(routineClock('', [], 'en-US').summary).toBeNull()
  })
})
