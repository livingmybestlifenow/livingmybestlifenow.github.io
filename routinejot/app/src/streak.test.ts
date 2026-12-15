import { describe, expect, it } from 'vitest'
import { exportBackup, parseBackup, presenceFromBackup } from './backup'
import { snapshotToCsv, visitsFromCsv } from './csv'
import { addDays } from './logic'
import {
  WELCOME_GAP_DAYS,
  WELCOME_LINES,
  awayLabel,
  cleanPresence,
  countStreak,
  daysBetween,
  freshStartNote,
  habitSlipNote,
  habitStreak,
  presenceAfterOpen,
  showingSlipNote,
  showingUpStreak,
  streakAside,
  streakHeadline,
  welcomeKept,
  welcomeLine,
  welcomeOffer,
} from './streak'
import { DEFAULT_SETTINGS, type Completion, type Routine, type Snapshot, type Task } from './types'

const created = Date.parse('2026-01-01T12:00:00')

function routine(days: number[] = [0, 1, 2, 3, 4, 5, 6], when = created): Routine {
  return {
    id: 'morning',
    name: 'Morning',
    time: '07:00',
    cue: 'After I get up',
    days,
    pillarId: null,
    goalId: null,
    steps: [
      { id: 'bed', label: 'Make the bed', minutes: 2, twoMinute: 'Straighten the blanket.', cue: '', tracked: true },
      { id: 'quiet', label: 'A quiet minute', minutes: 2, twoMinute: 'Three breaths.', cue: '', tracked: false },
    ],
    order: 0,
    createdAt: when,
    updatedAt: when,
  }
}

function done(dates: string[], stepId = 'bed'): Completion[] {
  return dates.map((date) => ({ id: `${date}|morning|${stepId}`, date, routineId: 'morning', stepId, done: true, at: 1 }))
}

function snapshot(partial: Partial<Snapshot> = {}): Snapshot {
  return {
    pillars: [],
    goals: [],
    identities: [],
    routines: [routine()],
    tasks: [],
    notes: [],
    completions: [],
    weeks: [],
    settings: { ...DEFAULT_SETTINGS, onboarded: true },
    ...partial,
  }
}

describe('streak counts', () => {
  const today = '2026-02-10'

  it('holds a run across one missed planned day', () => {
    const hit = Array.from({ length: 9 }, (_, index) => addDays(today, -10 + index))
    expect(hit).toHaveLength(9)
    expect(hit.at(-1)).toBe(addDays(today, -2))
    const streak = habitStreak(routine(), 'bed', done(hit), today)
    expect(streak).toMatchObject({ current: 9, best: 9, total: 9, slipped: true })
    expect(streakHeadline(streak)).toBe('9 days')
    expect(habitSlipNote(streak)).toMatch(/One planned day slipped/)
    expect(streakAside(streak)).toBe('Best 9 days · 9 days in all')
  })

  it('clears the current run after two missed planned days and keeps the best', () => {
    const hit = Array.from({ length: 6 }, (_, index) => addDays(today, -10 + index))
    const streak = habitStreak(routine(), 'bed', done(hit), today)
    expect(streak.current).toBe(0)
    expect(streak.best).toBe(6)
    expect(streak.total).toBe(6)
    expect(streak.slipped).toBe(false)
    expect(streakHeadline(streak)).toBe('Ready when you are')
    expect(freshStartNote(streak)).toMatch(/best run stays/)
    expect(habitSlipNote(streak)).toBeNull()
  })

  it('adds today after a single miss without counting the miss', () => {
    const hit = [addDays(today, -3), addDays(today, -2), today]
    const streak = habitStreak(routine(), 'bed', done(hit), today)
    expect(streak).toMatchObject({ current: 3, best: 3, total: 3, slipped: false })
  })

  it('does not treat today as a miss while it is still open', () => {
    const streak = habitStreak(routine(), 'bed', done([addDays(today, -1)]), today)
    expect(streak).toMatchObject({ current: 1, best: 1, total: 1, slipped: false })
  })

  it('ignores days before the routine existed', () => {
    const when = Date.parse('2026-02-10T09:00:00')
    const streak = habitStreak(routine([0, 1, 2, 3, 4, 5, 6], when), 'bed', done(['2026-02-01', '2026-02-09']), today)
    expect(streak).toMatchObject({ current: 0, best: 0, total: 0, slipped: false })
    expect(streakHeadline(streak)).toBe('No days yet')
  })

  it('counts only planned weekdays', () => {
    const item = routine([1, 3, 5], Date.parse('2026-02-02T09:00:00'))
    const streak = habitStreak(item, 'bed', done(['2026-02-02', '2026-02-04', '2026-02-09']), '2026-02-11')
    expect(streak.total).toBe(3)
    expect(streak.current).toBe(3)
    expect(streak.slipped).toBe(false)
  })

  it('counts a day on the page from a check, a finished task, or a note', () => {
    const task: Task = {
      id: 't1',
      title: 'Call',
      priority: 'A',
      rank: 1,
      status: 'done',
      date: '2026-02-02',
      pillarId: null,
      goalId: null,
      delegate: '',
      forwardedFrom: null,
      createdAt: 1,
      updatedAt: 1,
    }
    const open: Task = { ...task, id: 't2', status: 'open', date: '2026-02-08' }
    const snap = snapshot({
      completions: done(['2026-02-01']),
      tasks: [task, open],
      notes: [
        { date: '2026-02-03', text: 'Market', updatedAt: 1 },
        { date: '2026-02-05', text: '   ', updatedAt: 1 },
      ],
    })
    const streak = showingUpStreak(snap, '2026-02-05')
    expect(streak).toMatchObject({ current: 3, best: 3, total: 3, slipped: true })
    expect(showingSlipNote(streak)).toMatch(/Showing up today/)
  })

  it('starts the showing-up count again after two quiet days and keeps the best', () => {
    const snap = snapshot({ notes: [{ date: '2026-02-01', text: 'Here', updatedAt: 1 }] })
    const streak = showingUpStreak(snap, '2026-02-04')
    expect(streak).toMatchObject({ current: 0, best: 1, total: 1, slipped: false })
  })
})

describe('welcome back', () => {
  const today = '2026-02-10'
  const gap = addDays(today, -WELCOME_GAP_DAYS)

  it('uses a three-day gap and a stable line', () => {
    expect(WELCOME_GAP_DAYS).toBe(3)
    expect(daysBetween('2026-02-07', today)).toBe(3)
    expect(daysBetween(addDays(today, -2), today)).toBe(2)
    expect(welcomeLine(today)).toBe(welcomeLine(today))
    expect(WELCOME_LINES).toContain(welcomeLine(today))
    const other = WELCOME_LINES.findIndex((line) => line === welcomeLine(today))
    const shifted = WELCOME_LINES[(other + 1) % WELCOME_LINES.length]
    expect(welcomeLine('2026-02-11')).not.toBe(welcomeLine(today))
    expect(WELCOME_LINES).toContain(shifted)
  })

  it('shows once after a real gap and not for a new notebook', () => {
    const snap = snapshot({ completions: done([gap, addDays(gap, -1)]) })
    const offer = welcomeOffer({ lastSeen: gap, welcomedOn: null }, snap, today)
    expect(offer?.awayDays).toBe(3)
    expect(offer?.away).toBe(awayLabel(3))
    expect(offer?.suggestion?.twoMinute).toBe('Straighten the blanket.')
    expect(offer?.kept).toMatch(/Make the bed/)
    expect(welcomeOffer({ lastSeen: addDays(today, -2), welcomedOn: null }, snap, today)).toBeNull()
    expect(welcomeOffer({ lastSeen: gap, welcomedOn: today }, snap, today)).toBeNull()
    expect(welcomeOffer({ lastSeen: null, welcomedOn: null }, snapshot({ routines: [] }), today)).toBeNull()
  })

  it('seeds the first open after an update from the last recorded day', () => {
    const snap = snapshot({ notes: [{ date: gap, text: 'Still here', updatedAt: 1 }] })
    const settled = presenceAfterOpen({ lastSeen: null, welcomedOn: null }, snap, today, true)
    expect(settled.offer?.awayDays).toBe(3)
    expect(settled.presence.lastSeen).toBe(gap)
    const recent = presenceAfterOpen({ lastSeen: null, welcomedOn: null }, snapshot({ notes: [{ date: addDays(today, -1), text: 'Yesterday', updatedAt: 1 }] }), today, true)
    expect(recent.offer).toBeNull()
    expect(recent.presence.lastSeen).toBe(today)
  })

  it('does not welcome during setup, and a short return just records today', () => {
    const snap = snapshot()
    const setup = presenceAfterOpen({ lastSeen: gap, welcomedOn: null }, snap, today, false)
    expect(setup.offer).toBeNull()
    expect(setup.presence.lastSeen).toBe(today)
    const back = presenceAfterOpen({ lastSeen: today, welcomedOn: null }, snap, today, true)
    expect(back.offer).toBeNull()
    expect(back.presence.lastSeen).toBe(today)
  })

  it('keeps the tone plain', () => {
    const snap = snapshot({ completions: done(Array.from({ length: 4 }, (_, index) => addDays(gap, -index))) })
    const offer = welcomeOffer({ lastSeen: gap, welcomedOn: null }, snap, today)
    const copy = [offer?.line, offer?.kept, offer?.away, welcomeKept(snap, today), ...WELCOME_LINES, streakHeadline(countStreak([])), freshStartNote({ current: 0, best: 4, total: 4, slipped: false })].join('\n')
    expect(copy).not.toMatch(/!/)
    for (const banned of ['Atomic Habits', 'FranklinCovey', 'Franklin Planner', 'Franklin', '7 Habits', 'broke your streak', 'you broke']) {
      expect(copy.toLowerCase()).not.toContain(banned.toLowerCase())
    }
  })

  it('round-trips visit dates in a backup and a csv', () => {
    const snap = snapshot({ completions: done(['2026-02-01', '2026-02-02', '2026-02-04']) })
    const presence = cleanPresence({ lastSeen: '2026-02-04', welcomedOn: '2026-02-10' })
    const raw = exportBackup(snap, '2026-02-10T00:00:00.000Z', presence)
    const parsed = parseBackup(raw)
    expect(presenceFromBackup(raw)).toEqual(presence)
    expect(habitStreak(parsed.routines[0]!, 'bed', parsed.completions, '2026-02-10')).toEqual(habitStreak(snap.routines[0]!, 'bed', snap.completions, '2026-02-10'))
    expect(showingUpStreak(parsed, '2026-02-10')).toEqual(showingUpStreak(snap, '2026-02-10'))
    const csv = snapshotToCsv(snap, presence)
    expect(csv).toContain('visit,last-seen,2026-02-04')
    expect(csv).toContain('visit,welcomed-on,2026-02-10')
    expect(visitsFromCsv(csv)).toEqual(presence)
    expect(presenceFromBackup(exportBackup(snap))).toBeNull()
  })
})
