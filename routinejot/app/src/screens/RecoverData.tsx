import { useState } from 'react'
import { parseBackup, pickSnapshot } from '../backup'
import { csvToSnapshot } from '../csv'
import { listDailyBackups, readDailyBackup, captureSnapshot } from '../dailyBackup'
import { formatShortDate } from '../format'
import { previewGapFill, recordDates, type GapSource, type SourcePreview } from '../merge'
import { scanLeftovers } from '../recover'
import { useStore } from '../store'
import { Button, message } from '../ui'

function spanText(line: SourcePreview): string {
  if (!line.from || !line.to) return 'No dated records'
  if (line.from === line.to) return formatShortDate(line.from)
  return `${formatShortDate(line.from)} – ${formatShortDate(line.to)}`
}

export function RecoverData() {
  const store = useStore()
  const [files, setFiles] = useState<File[]>([])
  const [lines, setLines] = useState<SourcePreview[] | null>(null)
  const [merged, setMerged] = useState<GapSource['snapshot'] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)

  async function gather(chosen: File[]): Promise<GapSource[]> {
    const sources: GapSource[] = []
    for (const file of chosen) {
      const text = await file.text()
      const snapshot = file.name.toLowerCase().endsWith('.csv') || text.trimStart().startsWith('kind,') ? csvToSnapshot(text) : parseBackup(text)
      sources.push({ id: `file:${file.name}`, label: file.name, snapshot })
    }
    for (const copy of await listDailyBackups()) {
      const body = await readDailyBackup(copy.date)
      if (!body) continue
      sources.push({ id: `daily:${copy.date}`, label: `Automatic snapshot ${formatShortDate(copy.date)}`, snapshot: parseBackup(body) })
    }
    for (const finding of await scanLeftovers(pickSnapshot(store))) {
      sources.push({ id: finding.id, label: finding.source, snapshot: finding.snapshot })
    }
    sources.sort((a, b) => {
      const left = recordDates(a.snapshot)[0] ?? '9999-99-99'
      const right = recordDates(b.snapshot)[0] ?? '9999-99-99'
      return left < right ? -1 : left > right ? 1 : 0
    })
    return sources
  }

  async function preview(chosen = files) {
    setError(null)
    setDone(null)
    setBusy(true)
    try {
      const result = previewGapFill(pickSnapshot(store), await gather(chosen))
      setLines(result.lines)
      setMerged(result.snapshot)
    } catch (caught) {
      setError(message(caught))
    } finally {
      setBusy(false)
    }
  }

  async function apply() {
    if (!merged) return
    setError(null)
    setBusy(true)
    try {
      await captureSnapshot(pickSnapshot(store), 'safety')
      const summary = await store.mergeInto(merged, 'newest')
      setDone(`Added ${summary.added}. Updated ${summary.replaced}. Kept ${summary.kept} already on this device.`)
      setMerged(null)
    } catch (caught) {
      setError(message(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-3">
      <h3 className="text-lg font-semibold">Fill gaps</h3>
      <p className="text-sm leading-relaxed text-mist">
        Merges the files you choose with every automatic snapshot on this phone and any leftover records found here. Records are matched by id. The newest copy wins. Anything already on the plan stays. Days that no source actually has are not filled in.
      </p>
      <label className="grid gap-2">
        <span className="text-sm font-semibold text-mist">Backup files and CSV exports</span>
        <input
          data-testid="merge-file"
          className="field"
          type="file"
          multiple
          accept="application/json,.json,text/csv,.csv"
          onChange={(event) => {
            const chosen = [...(event.target.files ?? [])]
            event.target.value = ''
            setFiles(chosen)
            setLines(null)
            setMerged(null)
            setDone(null)
          }}
        />
      </label>
      {files.length ? <p className="text-sm text-mist">{files.length} file{files.length === 1 ? '' : 's'} selected. On-device snapshots are included too.</p> : <p className="text-sm text-mist">No files selected. On-device snapshots are still included.</p>}
      <Button variant="secondary" data-testid="gap-preview" disabled={busy} onClick={() => void preview()}>
        {busy ? 'Reading sources…' : 'Preview'}
      </Button>
      {lines ? (
        <ul className="grid gap-2" data-testid="gap-preview-list">
          {lines.length === 0 ? <li className="text-sm text-mist">No extra sources. The plan is unchanged.</li> : null}
          {lines.map((line) => (
            <li key={line.id} className="rounded-2xl border border-line p-3 text-sm leading-relaxed" data-testid={`gap-source-${line.id}`}>
              <span className="block font-semibold">{line.label}</span>
              <span className="text-mist">
                {spanText(line)}. Adds {line.added}. Updates {line.updated}.
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {merged ? (
        <Button data-testid="gap-apply" disabled={busy} onClick={() => void apply()}>
          Merge these records
        </Button>
      ) : null}
      {done ? (
        <p className="text-sm leading-relaxed text-sage" data-testid="merge-summary">
          {done}
        </p>
      ) : null}
      {error ? <p className="text-sm text-bad">{error}</p> : null}
    </div>
  )
}
