import { useState } from 'react'
import { useNav } from '../App'
import { parseBackup, backupFilename, exportBackup, pickSnapshot, presenceFromBackup } from '../backup'
import { csvFilename, snapshotToCsv } from '../csv'
import { localDate } from '../logic'
import { icsFilename, routinesToIcs } from '../ics'
import { SoundSettings } from '../SoundSettings'
import { InstallCard } from '../install'
import { DailyBackups } from './DailyBackups'
import { deliverFile } from '../share'
import { useStore } from '../store'
import { ThemePicker } from '../ThemePicker'
import { FREE_HABIT_LIMIT, FREE_NOTE_CHAR_LIMIT, FREE_ROUTINE_LIMIT, PRO_FLAGS } from '../tiers'
import { useLink } from '../link/context'
import { Button, message } from '../ui'

export function MoreScreen() {
  const store = useStore()
  const nav = useNav()
  const link = useLink()
  const { settings, updateSettings, storageLabel, refreshStorage } = store
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [wipeArmed, setWipeArmed] = useState(false)
  const [wipeText, setWipeText] = useState('')

  async function run(work: () => Promise<void>) {
    setError(null)
    try {
      await work()
    } catch (caught) {
      setError(message(caught))
    }
  }

  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <h1 className="text-3xl font-semibold tracking-tight">More</h1>
      <section className="page grid gap-3 p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Pro</h2>
          <button
            type="button"
            role="switch"
            aria-checked={settings.pro}
            data-testid="pro-toggle"
            className={settings.pro ? 'min-h-12 rounded-full fill-accent px-4 font-semibold' : 'min-h-12 rounded-full border border-line px-4 font-semibold text-cream'}
            onClick={() => void updateSettings({ pro: !settings.pro })}
          >
            {settings.pro ? 'On for this test' : 'Off'}
          </button>
        </div>
        <p className="leading-relaxed text-mist">Nothing is charged. This switch is the sandbox unlock. Payments are not part of this test.</p>
        <ul className="grid gap-2 text-sm leading-relaxed">
          {Object.values(PRO_FLAGS).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p className="text-sm leading-relaxed text-mist">
          Free includes every pillar, unlimited daily tasks, notes up to {FREE_NOTE_CHAR_LIMIT} characters, {FREE_ROUTINE_LIMIT} routines, {FREE_HABIT_LIMIT} tracked habits, CSV export, a calendar file of your routines, and the paper, floral, bold, and Dawn themes.
        </p>
      </section>
      <ThemePicker />
      <SoundSettings />
      <section className="page grid gap-3 p-4" data-testid="bible-setting">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Include Bible verses</h2>
          <button
            type="button"
            role="switch"
            aria-checked={settings.bibleVerses}
            data-testid="bible-toggle"
            className={settings.bibleVerses ? 'min-h-12 shrink-0 rounded-full fill-accent px-4 font-semibold' : 'min-h-12 shrink-0 rounded-full border border-line px-4 font-semibold text-cream'}
            onClick={() => void updateSettings({ bibleVerses: !settings.bibleVerses })}
          >
            {settings.bibleVerses ? 'On' : 'Off'}
          </button>
        </div>
        <p className="text-sm leading-relaxed text-mist">On by default. Off skips King James lines and shows another of the same kind, gas or brakes.</p>
      </section>
      <section className="page grid gap-3 p-4" data-testid="link-section">
        <h2 className="text-xl font-semibold">Phone and computer</h2>
        <p className="text-sm leading-relaxed text-mist">
          Link RoutineJot on this device to RoutineJot on your other screen. The plan syncs while both are open, and the link stays until you tap Unlink.
        </p>
        {link.view.status ? (
          <p data-testid="link-status" className="text-sm font-semibold" role="status">
            {link.view.status}
          </p>
        ) : null}
        {link.view.paired ? (
          <Button data-testid="link-unlink" variant="danger" onClick={link.unlink}>
            Unlink
          </Button>
        ) : link.view.phase === 'connecting' ? null : link.view.role === 'desktop' ? (
          <Button data-testid="link-open-desktop" variant="secondary" onClick={link.openCode}>
            Link to phone
          </Button>
        ) : (
          <Button data-testid="link-open-phone" variant="secondary" onClick={link.openScan}>
            Link a computer
          </Button>
        )}
      </section>
      <section className="page grid gap-3 p-4">
        <h2 className="text-xl font-semibold">Reminders</h2>
        <p className="text-sm leading-relaxed text-mist">
          A website cannot reliably ring while it is closed, especially on iPhone. Open RoutineJot and the day shows what is due. A calendar file is the dependable reminder: your calendar app sends it. That alarm only works if the calendar honors it.
        </p>
        <Button
          data-testid="export-ics"
          variant="secondary"
          onClick={() => {
            void run(async () => {
              const ics = routinesToIcs(store.routines)
              const result = await deliverFile(icsFilename(localDate()), new Blob([ics], { type: 'text/calendar' }))
              if (result !== 'canceled') setNote('Calendar file downloaded. Add it in your calendar app. Routines without a clock time are left out.')
            })
          }}
        >
          Download routine calendar
        </Button>
      </section>
      <DailyBackups />
      <section className="page grid gap-3 p-4">
        <h2 className="text-xl font-semibold">Your data</h2>
        <p className="text-sm leading-relaxed text-mist">CSV is tasks, routines, steps, completions, and the dates for the welcome note. The backup is JSON you can restore on this device. Streaks are counted from those records.</p>
        <Button
          data-testid="export-csv"
          variant="secondary"
          onClick={() => {
            void run(async () => {
              const result = await deliverFile(csvFilename(localDate()), new Blob([snapshotToCsv(pickSnapshot(store), store.presence)], { type: 'text/csv;charset=utf-8' }))
              if (result !== 'canceled') setNote('CSV saved.')
            })
          }}
        >
          Export CSV
        </Button>
        <Button
          data-testid="export-backup"
          variant="secondary"
          onClick={() => {
            void run(async () => {
              const result = await deliverFile(
                backupFilename(localDate()),
                new Blob([exportBackup(pickSnapshot(store), new Date().toISOString(), store.presence)], { type: 'application/json' }),
              )
              if (result !== 'canceled') setNote('Backup saved.')
            })
          }}
        >
          Download backup
        </Button>
        <label className="grid gap-2">
          <span className="text-sm font-semibold text-mist">Restore a backup</span>
          <input
            data-testid="restore-file"
            className="field"
            type="file"
            accept="application/json,.json"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (!file) return
              void run(async () => {
                const text = await file.text()
                await store.restoreBackup(parseBackup(text), presenceFromBackup(text))
                setNote('Backup restored on this device.')
              })
            }}
          />
        </label>
        <p data-testid="storage-used" className="text-sm text-mist">
          Storage used on this device: {storageLabel ?? 'unavailable'}
        </p>
        <Button variant="quiet" onClick={() => void refreshStorage()}>
          Refresh storage
        </Button>
        {wipeArmed ? (
          <div className="grid gap-2">
            <p className="text-sm leading-relaxed">Type delete to erase routines, tasks, and notes on this device. This starts the setup again. Daily copies from the last 30 days stay under Automatic backups.</p>
            <input data-testid="wipe-text" className="field" value={wipeText} onChange={(event) => setWipeText(event.target.value)} />
            <Button
              data-testid="wipe-confirm"
              variant="danger"
              disabled={wipeText.trim().toLowerCase() !== 'delete'}
              onClick={() => {
                void store
                  .wipe()
                  .then(() => {
                    setWipeArmed(false)
                    setWipeText('')
                    setNote('Everything in RoutineJot was deleted on this device.')
                  })
                  .catch((caught: unknown) => setError(message(caught)))
              }}
            >
              Delete all data
            </Button>
          </div>
        ) : (
          <Button data-testid="wipe" variant="danger" onClick={() => setWipeArmed(true)}>
            Delete all data
          </Button>
        )}
      </section>
      <InstallCard />
      <section className="page grid gap-3 p-4">
        <h2 className="text-xl font-semibold">Learn</h2>
        <p className="text-sm leading-relaxed text-mist">A short page on motivation and holding back. It is stored in the app, for Free and Pro.</p>
        <Button data-testid="open-learn" variant="secondary" onClick={nav.openLearn}>
          Gas and brakes
        </Button>
      </section>
      <Button data-testid="open-about" variant="secondary" onClick={nav.openAbout}>
        About
      </Button>
      {note ? (
        <p role="status" className="text-mist">
          {note}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-bad">
          {error}
        </p>
      ) : null}
    </div>
  )
}
