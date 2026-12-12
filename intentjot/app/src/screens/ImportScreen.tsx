import { useMemo, useState } from 'react'
import {
  applyRewrite,
  areaKeyForExisting,
  buildDrafts,
  capFlags,
  headingKey,
  markDuplicates,
  parsePlain,
  type ImportDraft,
} from '../import/text'
import { useStore } from '../store'
import { FREE_STATEMENTS_PER_AREA } from '../tiers'
import { Button, FieldLabel, Panel, ProMark, ProPitch } from '../ui'

export function ImportScreen({ onClose }: { onClose: () => void }) {
  const { areas, statements, settings, importRows } = useStore()
  const ordered = areas.slice().sort((a, b) => a.order - b.order)
  const [paste, setPaste] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [rewrite, setRewrite] = useState(true)
  const [defaultAreaId, setDefaultAreaId] = useState(ordered[0]?.id ?? '')
  const [drafts, setDrafts] = useState<ImportDraft[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const counts = useMemo(() => {
    const map = new Map<string, number>()
    for (const area of areas) map.set(areaKeyForExisting(area.id), statements.filter((item) => item.areaId === area.id).length)
    return map
  }, [areas, statements])
  const blocked = drafts ? capFlags(drafts.map((row) => row.areaKey), drafts.map((row) => row.include), counts, settings.pro, FREE_STATEMENTS_PER_AREA) : []

  async function readPaste() {
    setError(null)
    const next = markDuplicates(buildDrafts(parsePlain(paste), areas, defaultAreaId, rewrite), statements.map((item) => item.text))
    if (!next.length) {
      setError('No statements were found. Use a line, a paragraph, or a bullet for each one.')
      return
    }
    setDrafts(next)
  }

  async function readFile() {
    if (!file) return
    setError(null)
    setBusy(true)
    try {
      const { readDocument } = await import('../import/office')
      const blocks = await readDocument(file.name, new Uint8Array(await file.arrayBuffer()))
      const next = markDuplicates(buildDrafts(blocks, areas, defaultAreaId, rewrite), statements.map((item) => item.text))
      if (!next.length) {
        setError('No statements were found in that file.')
        return
      }
      setDrafts(next)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'That file could not be read on this device.')
    } finally {
      setBusy(false)
    }
  }

  function setRewriteMode(next: boolean) {
    setRewrite(next)
    setDrafts((rows) => (rows ? applyRewrite(rows, next) : rows))
  }

  function setDefaultArea(id: string) {
    setDefaultAreaId(id)
    setDrafts((rows) => rows?.map((row) => (row.fromHeading ? row : { ...row, areaKey: areaKeyForExisting(id) })) ?? rows)
  }

  async function commit() {
    if (!drafts) return
    const rows = drafts.flatMap((row, index) => {
      if (!row.include || blocked[index]) return []
      const areaId = row.areaKey.startsWith('id:') ? row.areaKey.slice(3) : null
      const newArea = row.areaKey.startsWith('new:') ? row.areaKey.slice(4) : null
      return [{ areaId, newArea, text: row.text.trim(), source: row.source }]
    })
    if (!rows.length) {
      setError('Choose at least one statement that fits.')
      return
    }
    setBusy(true)
    try {
      const count = await importRows(rows)
      if (!count) {
        setError(`Free includes ${FREE_STATEMENTS_PER_AREA} statements in each area. Nothing new was added.`)
        return
      }
      onClose()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The import could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  if (!drafts) {
    return (
      <div className="mx-auto grid max-w-xl gap-4" data-testid="import-setup">
        <button type="button" className="min-h-12 self-start font-semibold text-accenttext" onClick={onClose}>
          Back
        </button>
        <h1 className="text-3xl font-semibold tracking-tight">Import</h1>
        <p className="leading-relaxed text-mist">
          Bring statements from a document on this device. Nothing is uploaded. Word and Google Docs: download as .docx. LibreOffice: .odt. Also .rtf, .txt, and .md. Old .doc files and PDFs are not supported — save as .docx or paste.
        </p>
        <Panel className="grid gap-3">
          <label className="grid gap-2">
            <FieldLabel>File</FieldLabel>
            <input
              data-testid="import-file"
              className="field"
              type="file"
              accept=".docx,.odt,.rtf,.txt,.md,.text,.markdown,text/plain"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </label>
          <Button data-testid="import-read-file" variant="secondary" disabled={!file || busy} onClick={() => void readFile()}>
            {busy ? 'Reading…' : 'Read file'}
          </Button>
        </Panel>
        <Panel className="grid gap-3">
          <label className="grid gap-2">
            <FieldLabel>Or paste</FieldLabel>
            <textarea data-testid="import-paste" className="field min-h-40" value={paste} onChange={(event) => setPaste(event.target.value)} />
          </label>
          <Button data-testid="import-read-paste" disabled={!paste.trim()} onClick={() => void readPaste()}>
            Read pasted text
          </Button>
        </Panel>
        <label className="flex min-h-12 items-start gap-3">
          <input data-testid="rewrite-toggle" className="mt-1 size-5" type="checkbox" checked={rewrite} onChange={(event) => setRewriteMode(event.target.checked)} />
          <span>Rewrite “I am…”, “I will…”, and “I have…” as “It is my intention to…”. You will see both wordings before anything is saved.</span>
        </label>
        <label className="grid gap-2">
          <FieldLabel>Statements with no heading go to</FieldLabel>
          <select data-testid="import-default-area" className="field" value={defaultAreaId} onChange={(event) => setDefaultArea(event.target.value)}>
            {ordered.map((area) => (
              <option key={area.id} value={area.id}>
                {area.name}
              </option>
            ))}
          </select>
        </label>
        {error ? (
          <p className="text-bad" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    )
  }

  return (
    <div className="mx-auto grid max-w-xl gap-4" data-testid="import-preview">
      <button type="button" className="min-h-12 self-start font-semibold text-accenttext" onClick={() => setDrafts(null)}>
        Back
      </button>
      <h1 className="text-3xl font-semibold tracking-tight">Check before import</h1>
      <label className="flex min-h-12 items-start gap-3">
        <input data-testid="rewrite-toggle" className="mt-1 size-5" type="checkbox" checked={rewrite} onChange={(event) => setRewriteMode(event.target.checked)} />
        <span>Use the intention wording. Turn this off to keep the original lines.</span>
      </label>
      {drafts.map((row, index) => {
        const over = blocked[index]
        const areaName = labelFor(row.areaKey, areas)
        return (
          <Panel key={row.id} className="grid gap-3" data-testid={`import-row-${index}`}>
            <label className="flex min-h-12 items-start gap-3">
              <input
                className="mt-1 size-5"
                type="checkbox"
                checked={row.include && !over}
                disabled={over}
                onChange={(event) => {
                  const include = event.target.checked
                  setDrafts((rows) => rows?.map((item, itemIndex) => (itemIndex === index ? { ...item, include } : item)) ?? rows)
                }}
              />
              <span>
                <span className="font-semibold">{areaName}</span>
                {over ? (
                  <span className="mt-1 flex items-center gap-2 text-sm text-mist" data-testid="import-over-cap">
                    Over the free limit of {FREE_STATEMENTS_PER_AREA} in this area. <ProMark />
                  </span>
                ) : null}
                {row.duplicate ? <span className="mt-1 block text-sm text-mist">{row.duplicate}</span> : null}
              </span>
            </label>
            {row.source !== row.text ? <p className="text-sm leading-relaxed text-mist">Was: {row.source}</p> : null}
            <textarea
              data-testid={`import-text-${index}`}
              className="field min-h-24"
              value={row.text}
              onChange={(event) => {
                const text = event.target.value
                setDrafts((rows) => rows?.map((item, itemIndex) => (itemIndex === index ? { ...item, text, touched: true } : item)) ?? rows)
              }}
            />
            <label className="grid gap-2">
              <FieldLabel>Area</FieldLabel>
              <select
                data-testid={`import-area-${index}`}
                className="field"
                value={row.areaKey}
                onChange={(event) => {
                  const areaKey = event.target.value
                  setDrafts((rows) => rows?.map((item, itemIndex) => (itemIndex === index ? { ...item, areaKey, fromHeading: true } : item)) ?? rows)
                }}
              >
                {ordered.map((area) => (
                  <option key={area.id} value={areaKeyForExisting(area.id)}>
                    {area.name}
                  </option>
                ))}
                {row.areaKey.startsWith('new:') ? <option value={row.areaKey}>Create {row.areaKey.slice(4)}</option> : null}
              </select>
            </label>
          </Panel>
        )
      })}
      {!settings.pro && blocked.some(Boolean) ? <ProPitch /> : null}
      {error ? (
        <p className="text-bad" role="alert">
          {error}
        </p>
      ) : null}
      <Button data-testid="confirm-import" disabled={busy} onClick={() => void commit()}>
        {busy ? 'Saving…' : 'Import'}
      </Button>
    </div>
  )
}

function labelFor(areaKey: string, areas: { id: string; name: string }[]): string {
  if (areaKey.startsWith('new:')) return `New area · ${areaKey.slice(4)}`
  const id = areaKey.slice(3)
  return areas.find((area) => area.id === id)?.name ?? headingKey(areaKey)
}
