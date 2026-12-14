import { useEffect, useState } from 'react'
import { backupFilename } from '../backup'
import { DAILY_BACKUP_DAYS, listDailyBackups, readDailyBackup } from '../dailyBackup'
import { formatBytes, formatShortDate } from '../format'
import { deliverFile } from '../share'
import { useStore } from '../store'
import { Button, message } from '../ui'
import { RecoverData } from './RecoverData'

export function DailyBackups() {
  const store = useStore()
  const [copies, setCopies] = useState<{ date: string; savedAt: number; size: number }[]>([])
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
        A copy is saved on this device once a day, and again when you leave the app if an hour has passed and the plan changed. Copies older than {DAILY_BACKUP_DAYS} days are removed. These snapshots stay on this phone. Download a backup file if you want a copy off this device. This is included on Free and Pro.
      </p>
      {copies.length === 0 ? <p className="text-sm text-mist">Today’s copy appears after the planner finishes opening.</p> : null}
      <ul className="grid gap-3" data-testid="daily-list">
        {copies.map((copy) => (
          <li key={copy.date} className="grid gap-2 rounded-2xl border border-line p-3" data-testid={`daily-copy-${copy.date}`}>
            <span className="font-semibold">
              {formatShortDate(copy.date)}
              <span className="ml-2 text-sm font-normal text-mist">{formatBytes(copy.size)}</span>
            </span>
            <Button variant="secondary" data-testid={`daily-download-${copy.date}`} onClick={() => void download(copy.date).catch((caught: unknown) => setError(message(caught)))}>
              Download
            </Button>
          </li>
        ))}
      </ul>
      {note ? <p className="text-sm text-sage">{note}</p> : null}
      {error ? <p className="text-sm text-bad">{error}</p> : null}
      <RecoverData />
    </section>
  )
}
