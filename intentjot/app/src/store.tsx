import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  deleteAllData,
  deleteArea,
  deleteBlob,
  deleteStatement,
  loadAll,
  putAction,
  putArea,
  putAreas,
  putListen,
  putSettings,
  putStatement,
  putStatements,
  replaceAll,
  storageUsageLabel,
  type Snapshot,
} from './db'
import { editStatement, isBlankWording, localDate, reorder } from './logic'
import { applyTheme } from './theme'
import { flushVoices } from './voice/piper'
import { allows, canAddStatement, FREE_STATEMENTS_PER_AREA } from './tiers'
import type { Area, DailyAction, ListenDay, PauseChoice, Settings, Statement, StatementVoice } from './types'

type StoreValue = Snapshot & {
  ready: boolean
  error: string | null
  storageLabel: string | null
  clearError: () => void
  addArea: (name: string) => Promise<void>
  renameArea: (id: string, name: string) => Promise<void>
  removeArea: (id: string) => Promise<void>
  moveArea: (id: string, direction: -1 | 1) => Promise<void>
  createStatement: (
    areaId: string,
    text: string,
    extra?: { voice?: StatementVoice; pause?: PauseChoice | null; repeats?: number | null },
  ) => Promise<Statement>
  saveStatement: (previous: Statement, patch: { text?: string; voice?: StatementVoice; pause?: PauseChoice | null; repeats?: number | null }) => Promise<Statement>
  importRows: (rows: { areaId: string | null; newArea: string | null; text: string; source: string }[]) => Promise<number>
  removeStatement: (id: string) => Promise<void>
  moveStatement: (id: string, direction: -1 | 1) => Promise<void>
  saveAction: (text: string) => Promise<void>
  markListen: (seconds: number) => Promise<void>
  updateSettings: (patch: Partial<Settings>) => Promise<void>
  restoreBackup: (snapshot: Snapshot, blobs: { id: string; mime: string; bytes: ArrayBuffer }[]) => Promise<void>
  wipe: () => Promise<void>
  refreshStorage: () => Promise<void>
}

const StoreContext = createContext<StoreValue | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [storageLabel, setStorageLabel] = useState<string | null>(null)

  useEffect(() => {
    let cancel = false
    loadAll()
      .then((loaded) => {
        if (cancel) return
        applyTheme(loaded.settings.theme)
        setSnapshot(loaded)
      })
      .catch((caught: unknown) => {
        if (!cancel) setError(caught instanceof Error ? caught.message : 'IntentJot could not open on this device.')
      })
    void storageUsageLabel().then((label) => {
      if (!cancel) setStorageLabel(label)
    })
    return () => {
      cancel = true
    }
  }, [])

  const value = useMemo<StoreValue | null>(() => {
    if (!snapshot && !error) return null
    const base = snapshot ?? { areas: [], statements: [], actions: [], listens: [], settings: null as unknown as Settings }
    async function refreshStorage() {
      setStorageLabel(await storageUsageLabel())
    }
    return {
      ...base,
      ready: snapshot != null,
      error,
      storageLabel,
      clearError: () => setError(null),
      refreshStorage,
      addArea: async (name) => {
        const trimmed = name.trim()
        if (!trimmed || !snapshot) return
        const area: Area = { id: crypto.randomUUID(), name: trimmed, order: snapshot.areas.length, createdAt: Date.now() }
        await putArea(area)
        setSnapshot({ ...snapshot, areas: [...snapshot.areas, area] })
      },
      renameArea: async (id, name) => {
        if (!snapshot) return
        const area = snapshot.areas.find((item) => item.id === id)
        const trimmed = name.trim()
        if (!area || !trimmed || trimmed === area.name) return
        const next = { ...area, name: trimmed }
        await putArea(next)
        setSnapshot({ ...snapshot, areas: snapshot.areas.map((item) => (item.id === id ? next : item)) })
      },
      removeArea: async (id) => {
        if (!snapshot) return
        const doomed = snapshot.statements.filter((statement) => statement.areaId === id)
        await deleteArea(id)
        for (const statement of doomed) {
          if (statement.voice.kind === 'recording') await deleteBlob(statement.voice.blobId)
        }
        setSnapshot({
          ...snapshot,
          areas: reorder(snapshot.areas.filter((area) => area.id !== id), '', 1),
          statements: snapshot.statements.filter((statement) => statement.areaId !== id),
        })
        await refreshStorage()
      },
      moveArea: async (id, direction) => {
        if (!snapshot) return
        const areas = reorder(snapshot.areas, id, direction)
        await putAreas(areas)
        setSnapshot({ ...snapshot, areas })
      },
      createStatement: async (areaId, text, extra) => {
        if (!snapshot) throw new Error('IntentJot is still opening.')
        if (isBlankWording(text)) throw new Error('Write the statement before saving.')
        if (extra?.voice?.kind === 'recording' && !allows(snapshot.settings.pro, 'recordVoice')) {
          throw new Error('Recording your own voice is part of Pro.')
        }
        const siblings = snapshot.statements.filter((statement) => statement.areaId === areaId)
        if (!canAddStatement(snapshot.settings.pro, siblings.length)) {
          throw new Error(`Free includes ${FREE_STATEMENTS_PER_AREA} statements in each area. Pro removes the cap.`)
        }
        const now = Date.now()
        const statement: Statement = {
          id: crypto.randomUUID(),
          areaId,
          text: text.trim(),
          versions: [],
          voice: extra?.voice ?? { kind: 'none' },
          pause: extra?.pause ?? null,
          repeats: extra?.repeats ?? null,
          order: siblings.length,
          createdAt: now,
          updatedAt: now,
        }
        await putStatement(statement)
        setSnapshot({ ...snapshot, statements: [...snapshot.statements, statement] })
        return statement
      },
      saveStatement: async (previous, patch) => {
        if (!snapshot) throw new Error('IntentJot is still opening.')
        if (patch.text != null && isBlankWording(patch.text)) throw new Error('Write the statement before saving.')
        const next = editStatement(previous, patch, Date.now())
        if (next.voice.kind === 'recording' && !allows(snapshot.settings.pro, 'recordVoice')) {
          const kept = previous.voice.kind === 'recording' && previous.voice.blobId === next.voice.blobId
          if (!kept) throw new Error('Recording your own voice is part of Pro.')
        }
        if (previous.voice.kind === 'recording' && next.voice.kind !== 'recording') await deleteBlob(previous.voice.blobId)
        if (previous.voice.kind === 'recording' && next.voice.kind === 'recording' && previous.voice.blobId !== next.voice.blobId) {
          await deleteBlob(previous.voice.blobId)
        }
        await putStatement(next)
        setSnapshot({ ...snapshot, statements: snapshot.statements.map((item) => (item.id === next.id ? next : item)) })
        await refreshStorage()
        return next
      },
      removeStatement: async (id) => {
        if (!snapshot) return
        const statement = snapshot.statements.find((item) => item.id === id)
        await deleteStatement(id)
        if (statement?.voice.kind === 'recording') await deleteBlob(statement.voice.blobId)
        const rest = snapshot.statements.filter((item) => item.id !== id)
        const areaId = statement?.areaId
        const reordered = areaId ? reorder(rest.filter((item) => item.areaId === areaId), '', 1) : []
        const statements = rest.map((item) => reordered.find((row) => row.id === item.id) ?? item)
        if (reordered.length) await putStatements(reordered)
        setSnapshot({ ...snapshot, statements })
        await refreshStorage()
      },
      moveStatement: async (id, direction) => {
        if (!snapshot) return
        const statement = snapshot.statements.find((item) => item.id === id)
        if (!statement) return
        const siblings = snapshot.statements.filter((item) => item.areaId === statement.areaId)
        const moved = reorder(siblings, id, direction)
        await putStatements(moved)
        const statements = snapshot.statements.map((item) => moved.find((row) => row.id === item.id) ?? item)
        setSnapshot({ ...snapshot, statements })
      },
      importRows: async (rows) => {
        if (!snapshot) throw new Error('IntentJot is still opening.')
        let areas = snapshot.areas.slice()
        let statements = snapshot.statements.slice()
        const now = Date.now()
        const areaByName = new Map(areas.map((area) => [area.name.trim().toLowerCase(), area]))
        const madeAreas: Area[] = []
        const madeStatements: Statement[] = []
        for (const row of rows) {
          const text = row.text.trim()
          if (isBlankWording(text)) continue
          let area = row.areaId ? areas.find((item) => item.id === row.areaId) : undefined
          if (!area && row.newArea) {
            const key = row.newArea.trim().toLowerCase()
            area = areaByName.get(key)
            if (!area) {
              area = { id: crypto.randomUUID(), name: row.newArea.trim(), order: areas.length, createdAt: now }
              areas = [...areas, area]
              areaByName.set(key, area)
              madeAreas.push(area)
            }
          }
          if (!area) continue
          const count = statements.filter((item) => item.areaId === area.id).length
          if (!canAddStatement(snapshot.settings.pro, count)) continue
          const source = row.source.trim()
          const statement: Statement = {
            id: crypto.randomUUID(),
            areaId: area.id,
            text,
            versions: source && source !== text ? [{ text: source, at: now }] : [],
            voice: { kind: 'none' },
            pause: null,
            repeats: null,
            order: count,
            createdAt: now,
            updatedAt: now,
          }
          statements = [...statements, statement]
          madeStatements.push(statement)
        }
        if (madeAreas.length) await putAreas(madeAreas)
        if (madeStatements.length) await putStatements(madeStatements)
        setSnapshot({ ...snapshot, areas, statements })
        return madeStatements.length
      },
      saveAction: async (text) => {
        if (!snapshot) return
        const trimmed = text.trim()
        if (!trimmed) return
        const date = localDate()
        const existing = snapshot.actions.find((action) => action.date === date)
        const action: DailyAction = existing
          ? { ...existing, text: trimmed }
          : { id: crypto.randomUUID(), date, text: trimmed, createdAt: Date.now() }
        await putAction(action)
        const actions = existing ? snapshot.actions.map((item) => (item.id === action.id ? action : item)) : [...snapshot.actions, action]
        setSnapshot({ ...snapshot, actions })
      },
      markListen: async (seconds) => {
        if (!snapshot) return
        const date = localDate()
        const existing = snapshot.listens.find((day) => day.date === date)
        const day: ListenDay = {
          date,
          seconds: Math.max(existing?.seconds ?? 0, Math.round(seconds)),
          at: existing?.at ?? Date.now(),
        }
        await putListen(day)
        const listens = existing ? snapshot.listens.map((item) => (item.date === date ? day : item)) : [...snapshot.listens, day]
        setSnapshot({ ...snapshot, listens })
      },
      updateSettings: async (patch) => {
        if (!snapshot) return
        const settings = { ...snapshot.settings, ...patch }
        if (patch.theme) applyTheme(patch.theme)
        await putSettings(settings)
        setSnapshot({ ...snapshot, settings })
      },
      restoreBackup: async (next, blobs) => {
        await replaceAll(next, blobs)
        applyTheme(next.settings.theme)
        setSnapshot(next)
        await refreshStorage()
      },
      wipe: async () => {
        await deleteAllData()
        await flushVoices()
        const loaded = await loadAll()
        applyTheme(loaded.settings.theme)
        setSnapshot(loaded)
        await refreshStorage()
      },
    }
  }, [snapshot, error, storageLabel])

  if (!value) return <p className="px-4 pt-8 text-mist">Opening IntentJot on this device…</p>
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore(): StoreValue {
  const value = useContext(StoreContext)
  if (!value) throw new Error('IntentJot is still opening.')
  return value
}
