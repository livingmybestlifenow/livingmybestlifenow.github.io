import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  deleteAllData,
  deleteGoal,
  deleteIdentity,
  deletePillar,
  deleteRoutine,
  loadAll,
  putCompletion,
  putGoal,
  putIdentities,
  putIdentity,
  putNote,
  putPillar,
  putPillars,
  putRoutine,
  putSettings,
  putTask,
  putTasks,
  putWeek,
  readPlace,
  readPresence,
  readRoutineDraft,
  replaceAll,
  requestPersistentStorage,
  storageUsageLabel,
  writePlace,
  writePresence,
  writeRoutineDraft,
  clearRoutineDraft,
} from './db'
import {
  assertRoutineSave,
  byOrder,
  changePriority,
  cleanPlace,
  completionId,
  effectiveTheme,
  emptyWeek,
  localDate,
  identityRest,
  moveItem,
  moveRank,
  moveTaskToDate,
  nextRank,
  routineFromDraft,
  setStatus,
  weekStart,
  withFocus,
  withReview,
  withTask,
} from './logic'
import { captureSnapshot } from './dailyBackup'
import { mergeSnapshots, type MergeMode, type MergeSummary } from './merge'
import { clearSetup, writeMirror } from './mirror'
import { applyTheme } from './theme'
import { cleanPresence, presenceAfterOpen, samePresence, welcomeOffer, type Presence, type WelcomeOffer } from './streak'
import { boundedNote, canUseTheme, habitLimitMessage, routineLimitMessage } from './tiers'
import { routineFromTemplate } from './templates'
import {
  DEFAULT_SETTINGS,
  type Completion,
  type Goal,
  type Identity,
  type Pillar,
  type Priority,
  type Routine,
  type ScreenPlace,
  type Settings,
  type Snapshot,
  type Task,
  type TaskStatus,
  type TemplateId,
  type WeekPlan,
} from './types'

type StoreValue = Snapshot & {
  ready: boolean
  error: string | null
  storageLabel: string | null
  clearError: () => void
  refreshStorage: () => Promise<void>
  addPillar: (name: string) => Promise<void>
  renamePillar: (id: string, name: string) => Promise<void>
  setPillarValue: (id: string, value: string) => Promise<void>
  removePillar: (id: string) => Promise<void>
  movePillar: (id: string, direction: -1 | 1) => Promise<void>
  addGoal: (pillarId: string, text: string, targetDate: string | null) => Promise<string | undefined>
  removeGoal: (id: string) => Promise<void>
  addIdentity: (pillarId: string, text: string) => Promise<void>
  removeIdentity: (id: string) => Promise<void>
  moveIdentity: (id: string, direction: -1 | 1) => Promise<void>
  saveRoutine: (routine: Routine, isNew: boolean) => Promise<void>
  removeRoutine: (id: string) => Promise<void>
  toggleStep: (date: string, routineId: string, stepId: string) => Promise<void>
  addTask: (title: string, priority: Priority, date: string | null) => Promise<void>
  setTaskStatus: (id: string, status: TaskStatus) => Promise<void>
  setTaskDelegate: (id: string, delegate: string) => Promise<void>
  setTaskPriority: (id: string, priority: Priority) => Promise<void>
  moveTaskRank: (id: string, direction: -1 | 1) => Promise<void>
  moveTask: (id: string, date: string) => Promise<void>
  saveNote: (date: string, text: string) => Promise<void>
  saveFocus: (date: string, pillarId: string, text: string) => Promise<void>
  saveReview: (date: string, promptId: string, text: string) => Promise<void>
  updateSettings: (patch: Partial<Settings>) => Promise<void>
  finishOnboarding: (template: TemplateId) => Promise<void>
  restoreBackup: (snapshot: Snapshot, presence?: Presence | null) => Promise<void>
  presence: Presence
  welcome: WelcomeOffer | null
  dismissWelcome: () => Promise<void>
  mergeInto: (snapshot: Snapshot, mode: MergeMode) => Promise<MergeSummary>
  wipe: () => Promise<void>
  place: ScreenPlace
  routineDraft: Routine | null
  rememberPlace: (place: ScreenPlace) => void
  rememberRoutineDraft: (routine: Routine) => void
  forgetRoutineDraft: () => void
  applySynced: (job: (local: Snapshot) => Snapshot | null) => Promise<void>
}

let linkObserve: ((snapshot: Snapshot) => void) | null = null

export function setLinkObserver(observer: ((snapshot: Snapshot) => void) | null) {
  linkObserve = observer
}

const StoreContext = createContext<StoreValue | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [place, setPlace] = useState<ScreenPlace | null>(null)
  const [routineDraft, setRoutineDraft] = useState<Routine | null>(null)
  const [presence, setPresence] = useState<Presence>({ lastSeen: null, welcomedOn: null })
  const [welcome, setWelcome] = useState<WelcomeOffer | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [storageLabel, setStorageLabel] = useState<string | null>(null)
  const snapRef = useRef<Snapshot | null>(null)
  const placeRef = useRef<ScreenPlace | null>(null)
  const draftRef = useRef<Routine | null>(null)
  const presenceRef = useRef<Presence>({ lastSeen: null, welcomedOn: null })
  const queue = useRef(Promise.resolve())
  const placeChain = useRef(Promise.resolve())
  const draftChain = useRef(Promise.resolve())
  snapRef.current = snapshot
  placeRef.current = place
  draftRef.current = routineDraft

  function queuePlaceWrite() {
    placeChain.current = placeChain.current.then(async () => {
      const latest = placeRef.current
      if (latest) await writePlace(latest)
    }, async () => {
      const latest = placeRef.current
      if (latest) await writePlace(latest)
    })
  }

  function queueDraftWrite() {
    draftChain.current = draftChain.current.then(async () => {
      const latest = draftRef.current
      if (latest) await writeRoutineDraft(latest)
      else await clearRoutineDraft()
    }, async () => {
      const latest = draftRef.current
      if (latest) await writeRoutineDraft(latest)
      else await clearRoutineDraft()
    })
  }

  useEffect(() => {
    const flush = () => {
      if (snapRef.current) writeMirror(snapRef.current)
      queuePlaceWrite()
      queueDraftWrite()
      void requestPersistentStorage()
    }
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [])

  useEffect(() => {
    let cancel = false
    loadAll()
      .then(async (loaded) => {
        if (cancel) return
        const theme = effectiveTheme(loaded.settings)
        const settings = theme === loaded.settings.theme ? loaded.settings : { ...loaded.settings, theme }
        if (settings !== loaded.settings) await putSettings(settings)
        applyTheme(settings.theme)
        const next = { ...loaded, settings }
        writeMirror(next)
        snapRef.current = next
        const [storedPlace, storedDraft, storedPresence] = await Promise.all([
          readPlace().catch(() => null),
          readRoutineDraft().catch(() => null),
          readPresence().catch(() => null),
        ])
        if (cancel) return
        const today = localDate()
        const opened = cleanPlace(storedPlace, today)
        const draft = routineFromDraft(storedDraft)
        const visit = presenceAfterOpen(cleanPresence(storedPresence), next, today, next.settings.onboarded)
        if (!samePresence(cleanPresence(storedPresence), visit.presence)) {
          try {
            await writePresence(visit.presence)
          } catch {
            /* the note can show again next time */
          }
        }
        if (cancel) return
        placeRef.current = opened
        draftRef.current = draft
        presenceRef.current = visit.presence
        setPlace(opened)
        setRoutineDraft(draft)
        setPresence(visit.presence)
        setWelcome(visit.offer)
        setSnapshot(next)
        void captureSnapshot(next, 'open')
      })
      .catch((caught: unknown) => {
        if (!cancel) setError(caught instanceof Error ? caught.message : 'RoutineJot could not open on this device.')
      })
    void storageUsageLabel().then((label) => {
      if (!cancel) setStorageLabel(label)
    })
    return () => {
      cancel = true
    }
  }, [])

  useEffect(() => {
    const onVisibility = () => {
      const snap = snapRef.current
      if (!snap) return
      void captureSnapshot(snap, document.visibilityState === 'hidden' ? 'hidden' : 'visible')
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  const value = useMemo<StoreValue | null>(() => {
    if (!snapshot && !error) return null
    if (snapshot && !place) return null
    const base = snapshot ?? {
      pillars: [],
      goals: [],
      identities: [],
      routines: [],
      tasks: [],
      notes: [],
      completions: [],
      weeks: [],
      settings: DEFAULT_SETTINGS,
    }

    function commit(next: Snapshot) {
      writeMirror(next)
      snapRef.current = next
      setSnapshot(next)
      try {
        linkObserve?.(next)
      } catch {
        /* link bookkeeping must not block a save */
      }
    }

    function current(): Snapshot {
      const snap = snapRef.current
      if (!snap) throw new Error('RoutineJot is still opening.')
      return snap
    }

    async function refreshStorage() {
      setStorageLabel(await storageUsageLabel())
    }

    function enqueue<T>(work: () => Promise<T>): Promise<T> {
      const run = queue.current.then(work, work)
      queue.current = run.then(
        () => undefined,
        () => undefined,
      )
      return run
    }

    const api: StoreValue = {
      ...base,
      ready: snapshot != null,
      error,
      storageLabel,
      clearError: () => setError(null),
      refreshStorage,
      addPillar: async (name) => {
        const snap = current()
        const trimmed = name.trim()
        if (!trimmed) return
        const pillar: Pillar = { id: crypto.randomUUID(), name: trimmed, value: '', order: snap.pillars.length, createdAt: Date.now() }
        await putPillar(pillar)
        commit({ ...current(), pillars: [...current().pillars, pillar] })
      },
      renamePillar: async (id, name) => {
        const snap = current()
        const pillar = snap.pillars.find((item) => item.id === id)
        const trimmed = name.trim()
        if (!pillar || !trimmed || trimmed === pillar.name) return
        const next = { ...pillar, name: trimmed }
        await putPillar(next)
        commit({ ...current(), pillars: current().pillars.map((item) => (item.id === id ? next : item)) })
      },
      setPillarValue: async (id, value) => {
        const snap = current()
        const pillar = snap.pillars.find((item) => item.id === id)
        if (!pillar || pillar.value === value) return
        const next = { ...pillar, value }
        await putPillar(next)
        commit({ ...current(), pillars: current().pillars.map((item) => (item.id === id ? next : item)) })
      },
      removePillar: async (id) => {
        const snap = current()
        if (snap.pillars.length <= 1) throw new Error('Keep at least one life pillar.')
        const goalIds = new Set(snap.goals.filter((goal) => goal.pillarId === id).map((goal) => goal.id))
        await deletePillar(id)
        const pillars = moveItem(
          snap.pillars.filter((pillar) => pillar.id !== id),
          '',
          1,
        )
        if (pillars.length) await putPillars(pillars)
        commit({
          ...current(),
          pillars,
          goals: snap.goals.filter((goal) => goal.pillarId !== id),
          identities: snap.identities.filter((item) => item.pillarId !== id),
          routines: snap.routines.map((routine) => ({
            ...routine,
            pillarId: routine.pillarId === id ? null : routine.pillarId,
            goalId: routine.goalId && goalIds.has(routine.goalId) ? null : routine.goalId,
          })),
          tasks: snap.tasks.map((task) => ({
            ...task,
            pillarId: task.pillarId === id ? null : task.pillarId,
            goalId: task.goalId && goalIds.has(task.goalId) ? null : task.goalId,
          })),
        })
      },
      movePillar: async (id, direction) => {
        const pillars = moveItem(current().pillars, id, direction)
        await putPillars(pillars)
        commit({ ...current(), pillars })
      },
      addGoal: async (pillarId, text, targetDate) => {
        const trimmed = text.trim()
        if (!trimmed) return
        const snap = current()
        const goal: Goal = {
          id: crypto.randomUUID(),
          pillarId,
          text: trimmed,
          targetDate: targetDate || null,
          order: snap.goals.filter((item) => item.pillarId === pillarId).length,
          createdAt: Date.now(),
        }
        await putGoal(goal)
        commit({ ...current(), goals: [...current().goals, goal] })
        return goal.id
      },
      removeGoal: async (id) => {
        await deleteGoal(id)
        const snap = current()
        commit({
          ...snap,
          goals: snap.goals.filter((goal) => goal.id !== id),
          routines: snap.routines.map((routine) => (routine.goalId === id ? { ...routine, goalId: null } : routine)),
          tasks: snap.tasks.map((task) => (task.goalId === id ? { ...task, goalId: null } : task)),
        })
      },
      addIdentity: async (pillarId, text) => {
        const rest = identityRest(text)
        if (!rest) return
        const snap = current()
        const identity: Identity = {
          id: crypto.randomUUID(),
          pillarId,
          text: rest,
          order: snap.identities.filter((item) => item.pillarId === pillarId).length,
          createdAt: Date.now(),
        }
        await putIdentity(identity)
        commit({ ...current(), identities: [...current().identities, identity] })
      },
      removeIdentity: async (id) => {
        await deleteIdentity(id)
        commit({ ...current(), identities: current().identities.filter((item) => item.id !== id) })
      },
      moveIdentity: async (id, direction) => {
        const snap = current()
        const identity = snap.identities.find((item) => item.id === id)
        if (!identity) return
        const siblings = snap.identities.filter((item) => item.pillarId === identity.pillarId)
        const moved = moveItem(siblings, id, direction)
        await putIdentities(moved)
        const identities = snap.identities.map((item) => moved.find((row) => row.id === item.id) ?? item)
        commit({ ...current(), identities })
      },
      saveRoutine: async (routine, isNew) => {
        const snap = current()
        assertRoutineSave(snap.settings.pro, snap.routines, routine, isNew)
        const order = isNew ? snap.routines.length : routine.order
        const next = { ...routine, name: routine.name.trim(), order, updatedAt: Date.now() }
        if (!next.name) throw new Error('Name the routine first.')
        if (!next.days.length) throw new Error('Pick at least one day.')
        await putRoutine(next)
        const routines = isNew ? [...snap.routines, next] : snap.routines.map((item) => (item.id === next.id ? next : item))
        commit({ ...current(), routines })
      },
      removeRoutine: async (id) => {
        await deleteRoutine(id)
        const snap = current()
        commit({
          ...snap,
          routines: moveItem(
            snap.routines.filter((routine) => routine.id !== id),
            '',
            1,
          ),
          completions: snap.completions.filter((completion) => completion.routineId !== id),
        })
      },
      toggleStep: async (date, routineId, stepId) => {
        const snap = current()
        const id = completionId(date, routineId, stepId)
        const existing = snap.completions.find((row) => row.id === id)
        const completion: Completion = {
          id,
          date,
          routineId,
          stepId,
          done: existing ? !existing.done : true,
          at: Date.now(),
        }
        await putCompletion(completion)
        const completions = existing
          ? current().completions.map((row) => (row.id === id ? completion : row))
          : [...current().completions, completion]
        commit({ ...current(), completions })
      },
      addTask: async (title, priority, date) => {
        const trimmed = title.trim()
        if (!trimmed) return
        const snap = current()
        const now = Date.now()
        const task: Task = {
          id: crypto.randomUUID(),
          title: trimmed,
          priority,
          rank: nextRank(snap.tasks, date, priority),
          status: 'open',
          date,
          pillarId: null,
          goalId: null,
          delegate: '',
          forwardedFrom: null,
          createdAt: now,
          updatedAt: now,
        }
        const tasks = withTask(snap.tasks, task)
        await putTasks(tasks.filter((item) => item.date === date && item.priority === priority))
        commit({ ...current(), tasks })
      },
      setTaskStatus: async (id, status) => {
        const tasks = setStatus(current().tasks, id, status)
        const task = tasks.find((item) => item.id === id)
        if (!task) return
        await putTask(task)
        commit({ ...current(), tasks })
      },
      setTaskDelegate: async (id, delegate) => {
        const snap = current()
        const task = snap.tasks.find((item) => item.id === id)
        if (!task) return
        const next = { ...task, delegate: delegate.trim(), updatedAt: Date.now() }
        await putTask(next)
        commit({ ...current(), tasks: current().tasks.map((item) => (item.id === id ? next : item)) })
      },
      setTaskPriority: async (id, priority) => {
        const snap = current()
        const before = snap.tasks.find((item) => item.id === id)
        if (!before || before.priority === priority) return
        const tasks = changePriority(snap.tasks, id, priority)
        const touched = tasks.filter(
          (item) => item.date === before.date && (item.priority === before.priority || item.priority === priority),
        )
        await putTasks(touched)
        commit({ ...current(), tasks })
      },
      moveTaskRank: async (id, direction) => {
        const snap = current()
        const before = snap.tasks.find((item) => item.id === id)
        if (!before) return
        const tasks = moveRank(snap.tasks, id, direction)
        await putTasks(tasks.filter((item) => item.date === before.date && item.priority === before.priority))
        commit({ ...current(), tasks })
      },
      moveTask: async (id, date) => {
        const snap = current()
        const before = snap.tasks.find((item) => item.id === id)
        if (!before || !date || before.date === date) return
        const tasks = moveTaskToDate(snap.tasks, id, date)
        const touched = tasks.filter(
          (item) => item.priority === before.priority && (item.date === date || item.date === before.date),
        )
        await putTasks(touched)
        commit({ ...current(), tasks })
      },
      saveNote: async (date, text) => {
        const previous = current().notes.find((item) => item.date === date)?.text ?? ''
        const bounded = boundedNote(current().settings.pro, previous, text)
        if (previous === bounded) return
        const note = { date, text: bounded, updatedAt: Date.now() }
        await putNote(note)
        const notes = current().notes.some((item) => item.date === date)
          ? current().notes.map((item) => (item.date === date ? note : item))
          : [...current().notes, note]
        commit({ ...current(), notes })
      },
      saveFocus: async (date, pillarId, text) => {
        if (!current().settings.pro) throw new Error('The weekly plan is part of Pro.')
        const start = weekStart(date)
        const existing = current().weeks.find((week) => week.weekStart === start) ?? emptyWeek(start)
        const week = withFocus(existing, pillarId, text)
        await putWeek(week)
        commit(upsertWeek(current(), week))
      },
      saveReview: async (date, promptId, text) => {
        if (!current().settings.pro) throw new Error('The weekly review is part of Pro.')
        const start = weekStart(date)
        const existing = current().weeks.find((week) => week.weekStart === start) ?? emptyWeek(start)
        const week = withReview(existing, promptId, text)
        await putWeek(week)
        commit(upsertWeek(current(), week))
      },
      updateSettings: async (patch) => {
        const snap = current()
        let settings: Settings = { ...snap.settings, ...patch }
        if (!canUseTheme(settings.pro, settings.theme)) settings = { ...settings, theme: 'light' }
        await putSettings(settings)
        applyTheme(effectiveTheme(settings))
        commit({ ...current(), settings })
      },
      finishOnboarding: async (template) => {
        const snap = current()
        if (!snap.pillars.length) throw new Error('Keep at least one life pillar.')
        if (snap.routines.length >= 3 && !snap.settings.pro) throw new Error(routineLimitMessage())
        const routine = routineFromTemplate(template, snap.routines.length)
        const tracked = routine.steps.filter((step) => step.tracked).length
        if (tracked > 5 && !snap.settings.pro) throw new Error(habitLimitMessage())
        await putRoutine(routine)
        const settings = { ...snap.settings, onboarded: true }
        const next = { ...current(), routines: [...current().routines, routine], settings }
        writeMirror(next)
        clearSetup()
        await putSettings(settings)
        commit(next)
      },
      restoreBackup: async (incoming, restored) => {
        const settings = { ...incoming.settings, theme: effectiveTheme(incoming.settings) }
        const next = { ...incoming, settings }
        await replaceAll(next, restored ? [] : ['presence'])
        const today = localDate()
        const visit = restored ? cleanPresence(restored) : presenceRef.current
        if (restored) await writePresence(visit)
        presenceRef.current = visit
        setPresence(visit)
        setWelcome(settings.onboarded ? welcomeOffer(visit, next, today) : null)
        applyTheme(settings.theme)
        commit(next)
        await refreshStorage()
      },
      mergeInto: async (incoming, mode) => {
        const snap = current()
        const merged = mergeSnapshots(snap, incoming, mode)
        const next = { ...merged.snapshot, settings: snap.settings }
        await replaceAll(next, ['presence'])
        commit(next)
        await refreshStorage()
        return merged.summary
      },
      wipe: async () => {
        const next = await deleteAllData()
        const visit = { lastSeen: localDate(), welcomedOn: null }
        await writePresence(visit)
        presenceRef.current = visit
        setPresence(visit)
        setWelcome(null)
        applyTheme('light')
        commit(next)
        await refreshStorage()
      },
      place: place ?? cleanPlace(null, localDate()),
      routineDraft,
      rememberPlace: (next) => {
        const cleaned = cleanPlace(next, localDate())
        placeRef.current = cleaned
        setPlace(cleaned)
        queuePlaceWrite()
      },
      rememberRoutineDraft: (routine) => {
        draftRef.current = routine
        setRoutineDraft(routine)
        queueDraftWrite()
      },
      forgetRoutineDraft: () => {
        draftRef.current = null
        setRoutineDraft(null)
        queueDraftWrite()
      },
      presence,
      welcome,
      dismissWelcome: async () => {
        const visit = { lastSeen: localDate(), welcomedOn: localDate() }
        presenceRef.current = visit
        setPresence(visit)
        setWelcome(null)
        try {
          await writePresence(visit)
        } catch {
          /* the note is already closed */
        }
      },
      applySynced: async (job) => {
        const next = job(current())
        if (!next) return
        const settings = { ...next.settings, theme: effectiveTheme(next.settings), onboarded: current().settings.onboarded || next.settings.onboarded }
        const ready = { ...next, settings }
        await replaceAll(ready, ['place', 'routine-draft', 'presence'])
        applyTheme(settings.theme)
        commit(ready)
      },
    }
    const mutations: (keyof StoreValue)[] = [
      'addPillar',
      'renamePillar',
      'setPillarValue',
      'removePillar',
      'movePillar',
      'addGoal',
      'removeGoal',
      'addIdentity',
      'removeIdentity',
      'moveIdentity',
      'saveRoutine',
      'removeRoutine',
      'toggleStep',
      'addTask',
      'setTaskStatus',
      'setTaskDelegate',
      'setTaskPriority',
      'moveTaskRank',
      'moveTask',
      'saveNote',
      'saveFocus',
      'saveReview',
      'updateSettings',
      'finishOnboarding',
      'restoreBackup',
      'mergeInto',
      'wipe',
      'applySynced',
    ]
    for (const key of mutations) {
      const fn = api[key]
      if (typeof fn !== 'function') continue
      const call = fn as (...args: never[]) => Promise<unknown>
      api[key] = ((...args: never[]) => enqueue(() => call(...args))) as never
    }
    return api
  }, [snapshot, error, storageLabel, place, routineDraft, presence, welcome])

  if (!value) return <p className="px-4 pt-8 text-lg">Opening RoutineJot on this device…</p>
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

function upsertWeek(snapshot: Snapshot, week: WeekPlan): Snapshot {
  const weeks = snapshot.weeks.some((item) => item.weekStart === week.weekStart)
    ? snapshot.weeks.map((item) => (item.weekStart === week.weekStart ? week : item))
    : [...snapshot.weeks, week]
  return { ...snapshot, weeks }
}

export function useStore(): StoreValue {
  const value = useContext(StoreContext)
  if (!value) throw new Error('RoutineJot is still opening.')
  return value
}

export function usePillars(): Pillar[] {
  return byOrder(useStore().pillars)
}
