import { listBlobs, normalizeStatement, type Snapshot } from './db'
import { cleanSettings } from './logic'
import type { AudioBlob, DailyAction, ListenDay, Statement } from './types'
import { unzipStore, zipStore } from './zip'

export type BackupPayload = Snapshot & { blobs: AudioBlob[] }

function bytesOf(value: string): Uint8Array {
  return new TextEncoder().encode(value)
}

function textOf(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes)
}

export async function buildBackup(snapshot: Snapshot): Promise<Uint8Array> {
  const blobs = await listBlobs()
  const manifest = {
    app: 'intentjot',
    version: 1,
    exportedAt: Date.now(),
    areas: snapshot.areas,
    statements: snapshot.statements,
    actions: snapshot.actions,
    listens: snapshot.listens,
    settings: snapshot.settings,
    audio: blobs.map((blob) => ({ id: blob.id, mime: blob.mime, file: `audio/${blob.id}` })),
  }
  const entries = [
    { name: 'backup.json', data: bytesOf(JSON.stringify(manifest)) },
    ...blobs.map((blob) => ({ name: `audio/${blob.id}`, data: new Uint8Array(blob.bytes) })),
  ]
  return zipStore(entries)
}

export function parseBackup(bytes: Uint8Array): BackupPayload {
  const entries = unzipStore(bytes)
  const json = entries.find((entry) => entry.name === 'backup.json')
  if (!json) throw new Error('This file is not an IntentJot backup.')
  const parsed = JSON.parse(textOf(json.data)) as {
    app?: string
    version?: number
    areas?: unknown
    statements?: unknown
    actions?: unknown
    listens?: unknown
    settings?: unknown
    audio?: { id?: string; mime?: string; file?: string }[]
  }
  if (parsed.app !== 'intentjot' || parsed.version !== 1) throw new Error('This backup is from a different app or a newer IntentJot.')
  const areas = Array.isArray(parsed.areas) ? parsed.areas.filter((area) => area && typeof (area as { id?: string }).id === 'string' && typeof (area as { name?: string }).name === 'string') : []
  const statements = Array.isArray(parsed.statements)
    ? (parsed.statements as Statement[]).filter((row) => row && typeof row.id === 'string' && typeof row.text === 'string').map((row) => normalizeStatement(row))
    : []
  const actions = Array.isArray(parsed.actions) ? (parsed.actions as DailyAction[]).filter((row) => row && typeof row.id === 'string' && typeof row.text === 'string') : []
  const listens = Array.isArray(parsed.listens) ? (parsed.listens as ListenDay[]).filter((row) => row && typeof row.date === 'string') : []
  const blobs: AudioBlob[] = []
  for (const audio of parsed.audio ?? []) {
    if (!audio?.id || !audio.file) continue
    const file = entries.find((entry) => entry.name === audio.file)
    if (!file) continue
    const copy = new ArrayBuffer(file.data.byteLength)
    new Uint8Array(copy).set(file.data)
    blobs.push({ id: audio.id, mime: audio.mime || 'application/octet-stream', bytes: copy })
  }
  return {
    areas: areas as Snapshot['areas'],
    statements,
    actions,
    listens,
    settings: cleanSettings(parsed.settings as Partial<Snapshot['settings']>),
    blobs,
  }
}
