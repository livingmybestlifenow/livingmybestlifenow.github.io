import { useEffect, useState } from 'react'
import { statementCardText, voiceLabel } from '../logic'
import { useStore } from '../store'
import { canAddStatement, FREE_STATEMENTS_PER_AREA } from '../tiers'
import { INTENT_PREFIX, type Area, type Statement } from '../types'
import { Button, Panel, ProMark } from '../ui'
import { ImportScreen } from './ImportScreen'
import { StatementEditor } from './StatementEditor'

export function WordsScreen() {
  const { areas, statements, settings, addArea, removeArea, moveArea, moveStatement } = useStore()
  const [editing, setEditing] = useState<{ statement: Statement; isNew: boolean } | null>(null)
  const [areaName, setAreaName] = useState('')
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const ordered = areas.slice().sort((a, b) => a.order - b.order)

  if (importing) return <ImportScreen onClose={() => setImporting(false)} />

  if (editing) {
    const current = editing.isNew ? editing.statement : (statements.find((statement) => statement.id === editing.statement.id) ?? editing.statement)
    return <StatementEditor statement={current} isNew={editing.isNew} onBack={() => setEditing(null)} />
  }

  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <h1 className="text-3xl font-semibold tracking-tight">Words</h1>
      <p className="leading-relaxed text-mist">Group statements into the parts of life you care about. Rename them, add your own, or drop one you don’t use.</p>
      <Button data-testid="import-open" variant="secondary" onClick={() => setImporting(true)}>
        Import from document
      </Button>
      {ordered.map((area, index) => {
        const rows = statements.filter((statement) => statement.areaId === area.id).sort((a, b) => a.order - b.order)
        const capped = !canAddStatement(settings.pro, rows.length)
        return (
          <Panel key={area.id} className="grid gap-3" data-testid={`area-${area.name}`}>
            <AreaName area={area} onError={setError} />
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" disabled={index === 0} onClick={() => void moveArea(area.id, -1)}>
                Move up
              </Button>
              <Button variant="secondary" disabled={index === ordered.length - 1} onClick={() => void moveArea(area.id, 1)}>
                Move down
              </Button>
            </div>
            <ul className="grid gap-2">
              {rows.map((statement, rowIndex) => (
                <li key={statement.id} className="rounded-2xl bg-panel2 px-3 py-3">
                  <button type="button" className="min-h-12 w-full text-left" onClick={() => setEditing({ statement, isNew: false })}>
                    <span className="block font-semibold leading-snug break-words">{statementCardText(statement.text)}</span>
                    <span className="mt-1 block text-sm text-mist">{voiceLabel(statement)}</span>
                  </button>
                  <Button className="mt-2" data-testid={`edit-${statement.id}`} onClick={() => setEditing({ statement, isNew: false })}>
                    Edit
                  </Button>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <Button variant="secondary" disabled={rowIndex === 0} onClick={() => void moveStatement(statement.id, -1)}>
                      Up
                    </Button>
                    <Button variant="secondary" disabled={rowIndex === rows.length - 1} onClick={() => void moveStatement(statement.id, 1)}>
                      Down
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-mist">
                {rows.length} statement{rows.length === 1 ? '' : 's'}
                {settings.pro ? '' : ` · ${FREE_STATEMENTS_PER_AREA} on Free`}
              </span>
              {capped ? <ProMark /> : null}
            </div>
            <Button
              data-testid={`add-statement-${area.name}`}
              disabled={capped}
              onClick={() => {
                const now = Date.now()
                setEditing({
                  isNew: true,
                  statement: {
                    id: crypto.randomUUID(),
                    areaId: area.id,
                    text: INTENT_PREFIX,
                    versions: [],
                    voice: { kind: 'none' },
                    pause: null,
                    repeats: null,
                    order: rows.length,
                    createdAt: now,
                    updatedAt: now,
                  },
                })
              }}
            >
              {capped ? 'Pro removes the cap' : 'Add a statement'}
            </Button>
            {pendingDelete === area.id ? (
              <Button
                variant="danger"
                onClick={() => {
                  void removeArea(area.id)
                    .then(() => setPendingDelete(null))
                    .catch((caught: unknown) => setError(message(caught)))
                }}
              >
                Delete {area.name} and its {rows.length} statements
              </Button>
            ) : (
              <Button variant="quiet" onClick={() => setPendingDelete(area.id)}>
                Delete area
              </Button>
            )}
          </Panel>
        )
      })}
      <Panel className="grid gap-3">
        <label className="grid gap-2">
          <span className="text-sm font-semibold text-mist">New area</span>
          <input className="field" data-testid="new-area" value={areaName} placeholder="Name" onChange={(event) => setAreaName(event.target.value)} />
        </label>
        <Button
          variant="secondary"
          onClick={() => {
            void addArea(areaName)
              .then(() => setAreaName(''))
              .catch((caught: unknown) => setError(message(caught)))
          }}
        >
          Add area
        </Button>
      </Panel>
      {error ? (
        <p className="text-bad" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}

function AreaName({ area, onError }: { area: Area; onError: (message: string) => void }) {
  const { renameArea } = useStore()
  const [name, setName] = useState(area.name)
  useEffect(() => setName(area.name), [area.name])
  return (
    <label className="grid gap-2">
      <span className="text-sm font-semibold text-mist">Area</span>
      <input
        className="field"
        value={name}
        aria-label={`Rename ${area.name}`}
        onChange={(event) => setName(event.target.value)}
        onBlur={() => {
          const trimmed = name.trim()
          if (!trimmed) {
            setName(area.name)
            return
          }
          void renameArea(area.id, trimmed).catch((caught: unknown) => onError(message(caught)))
        }}
      />
    </label>
  )
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'That change could not be saved.'
}
