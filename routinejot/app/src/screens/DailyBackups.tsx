import { useEffect, useState } from 'react'
import { backupFilename, parseBackup } from '../backup'
import { DAILY_BACKUP_DAYS, listDailyBackups, readDailyBackup } from '../dailyBackup'
import { formatShortDate } from '../format'
import { deliverFile } from '../share'
import { useStore } from '../store'
import { Button, message } from '../ui'

export function DailyBackups() {
  const store = useStore()
  const [copies, setCopies] = useState<{ date: string; savedAt: number }[]>([])
  const [pending, setPending] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancel = false
    void listDailyBackups()
      .then((rows) => {
        if (!cancel) setCopies(rows)
      })
      .catch((caught: unknown) => {
        if (!cancel) setError(message(caught))
      })
    return () => {
      cancel = true
    }
  }, [store.tasks, store.routines, store.notes, store.settings])

  async function restore(date: string) {
    setError(null)
    const body = await readDailyBackup(date)
    if (!body) {
      setError('That daily copy is no longer on this device.')
      setPending(null)
      return
    }
    await store.restoreBackup(parseBackup(body))
    setPending(null)
    setNote(`Restored the copy from ${formatShortDate(date)}.`)
  }

  async function download(date: string) {
    setError(null)
    const body = await readDailyBackup(date)
    if (!body) {
      setError('That daily copy is no longer on this device.')
      return
    }
    const result = await deliverFile(backupFilename(date), new Blob([body], { type: 'application/json' }))
    if (result !== 'canceled') setNote(`Downloaded the copy from ${formatShortDate(date)}.`)
  }

  return (
    <section className="page grid gap-3 p-4" data-testid="daily-backups">
      <h2 className="text-xl font-semibold">Automatic backups</h2>
      <p className="text-sm leading-relaxed text-mist">
        A copy is saved on this device each day and kept for {DAILY_BACKUP_DAYS} days. Older copies are removed. This is included on Free and Pro.
      </p>
      {copies.length === 0 ? <p className="text-sm text-mist">Today’s copy appears after the planner finishes opening.</p> : null}
      <ul className="grid gap-3" data-testid="daily-list">
        {copies.map((copy) => (
          <li key={copy.date} className="grid gap-2 rounded-2xl border border-line p-3" data-testid={`daily-copy-${copy.date}`}>
            <span className="font-semibold">{formatShortDate(copy.date)}</span>
            {pending === copy.date ? (
              <Button data-testid={`daily-restore-${copy.date}`} onClick={() => void restore(copy.date).catch((caught: unknown) => setError(message(caught)))}>
                Replace the plan with this day
              </Button>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" data-testid={`daily-restore-${copy.date}`} onClick={() => setPending(copy.date)}>
                  Restore
                </Button>
                <Button variant="secondary" data-testid={`daily-download-${copy.date}`} onClick={() => void download(copy.date).catch((caught: unknown) => setError(message(caught)))}>
                  Download
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {note ? <p className="text-sm text-sage">{note}</p> : null}
      {error ? <p className="text-sm text-bad">{error}</p> : null}
    </section>
  )
}
