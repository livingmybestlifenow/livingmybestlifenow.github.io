import { useState } from 'react'
import { buildBackup, parseBackup } from '../backup'
import { csvFilename, statementsToCsv } from '../csv'
import { formatClock } from '../format'
import { localDate, parseClock, reminderClock } from '../logic'
import { icsReminder, scheduleTrigger, triggerSupported } from '../reminder'
import { deliverFile } from '../share'
import { useStore } from '../store'
import { applyTheme } from '../theme'
import { PRO_FLAGS, proPriceLine } from '../tiers'
import { DISCLAIMER, METHOD_URL, STICK_LINE } from '../types'
import { Button, FieldLabel, Panel } from '../ui'
import { InstallCard } from '../install'
import { ImportScreen } from './ImportScreen'

export function MoreScreen() {
  const store = useStore()
  const { settings, updateSettings, storageLabel, refreshStorage } = store
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [wipeArmed, setWipeArmed] = useState(false)
  const [wipeText, setWipeText] = useState('')
  const [importing, setImporting] = useState(false)
  if (importing) return <ImportScreen onClose={() => setImporting(false)} />

  async function exportCsv() {
    const csv = statementsToCsv(store.areas, store.statements)
    const result = await deliverFile(csvFilename(), new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    setMessage(result === 'canceled' ? null : 'CSV saved. It is your statements, not the audio.')
  }

  async function exportBackup() {
    const bytes = await buildBackup(store)
    const copy = new ArrayBuffer(bytes.byteLength)
    new Uint8Array(copy).set(bytes)
    const result = await deliverFile(`intentjot-backup-${localDate()}.zip`, new Blob([copy], { type: 'application/zip' }))
    setMessage(result === 'canceled' ? null : 'Backup saved. It includes statements and audio stored in the app.')
  }

  async function restore(file: File) {
    const parsed = parseBackup(new Uint8Array(await file.arrayBuffer()))
    await store.restoreBackup(parsed, parsed.blobs)
    setMessage('Backup restored on this device.')
  }

  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <h1 className="text-3xl font-semibold tracking-tight">More</h1>
      <Button data-testid="import-open" variant="secondary" onClick={() => setImporting(true)}>
        Import from document
      </Button>
      <Panel className="grid gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Pro</h2>
          <button
            type="button"
            role="switch"
            aria-checked={settings.pro}
            data-testid="pro-toggle"
            className={settings.pro ? 'min-h-12 rounded-full bg-accent px-4 font-semibold text-ink' : 'min-h-12 rounded-full border border-line px-4 font-semibold'}
            onClick={() => void updateSettings({ pro: !settings.pro })}
          >
            {settings.pro ? 'On for this test' : 'Off'}
          </button>
        </div>
        <p className="leading-relaxed text-mist">{proPriceLine()} Nothing is charged. This switch is the sandbox unlock for the one-month test.</p>
        <ul className="grid gap-2 text-sm leading-relaxed">
          {Object.values(PRO_FLAGS).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p className="text-sm leading-relaxed text-mist">Free includes the six life areas, 3 statements in each, and the computer voices. Your data stays on this device either way.</p>
      </Panel>
      <Panel className="grid gap-3">
        <h2 className="text-xl font-semibold">Appearance</h2>
        <Button
          data-testid="theme-toggle"
          variant="secondary"
          onClick={() => {
            const theme = settings.theme === 'dark' ? 'light' : 'dark'
            applyTheme(theme)
            void updateSettings({ theme })
          }}
        >
          {settings.theme === 'dark' ? 'Use light mode' : 'Use dark mode'}
        </Button>
      </Panel>
      <Panel className="grid gap-3">
        <h2 className="text-xl font-semibold">Daily reminder</h2>
        <p className="text-sm leading-relaxed text-mist">
          A website cannot reliably ring while it is closed, especially on iPhone. A calendar reminder is the dependable option. If this browser offers scheduled notifications, you can try one. It is easy for the browser to drop.
        </p>
        <label className="grid gap-2">
          <FieldLabel>Time</FieldLabel>
          <input
            data-testid="reminder-time"
            className="field"
            type="time"
            value={reminderClock(settings)}
            onChange={(event) => {
              const clock = parseClock(event.target.value)
              if (clock) void updateSettings({ reminderHour: clock.hour, reminderMinute: clock.minute })
            }}
          />
        </label>
        <Button
          variant="secondary"
          onClick={() => {
            const ics = icsReminder(settings.reminderHour, settings.reminderMinute)
            void deliverFile('intentjot-reminder.ics', new Blob([ics], { type: 'text/calendar' })).then(() => setMessage('Calendar reminder downloaded. Add it in your calendar app.'))
          }}
        >
          Download a daily calendar reminder
        </Button>
        {triggerSupported() ? (
          <Button
            variant="secondary"
            onClick={() => {
              void scheduleTrigger(settings.reminderHour, settings.reminderMinute).then(setMessage)
            }}
          >
            Try a notification at {reminderClock(settings)}
          </Button>
        ) : (
          <p className="text-sm text-mist">Scheduled notifications are not available in this browser.</p>
        )}
      </Panel>
      <Panel className="grid gap-3">
        <h2 className="text-xl font-semibold">Your data</h2>
        <p className="text-sm leading-relaxed text-mist">Export whenever you want. CSV is the wording. The backup is a zip with the wording and audio kept in the app. Voice models you downloaded can be downloaded again.</p>
        <Button data-testid="export-csv" variant="secondary" onClick={() => void exportCsv().catch((caught: unknown) => setError(text(caught)))}>
          Export CSV
        </Button>
        <Button data-testid="export-backup" variant="secondary" onClick={() => void exportBackup().catch((caught: unknown) => setError(text(caught)))}>
          Download backup
        </Button>
        <label className="grid gap-2">
          <FieldLabel>Restore a backup</FieldLabel>
          <input
            data-testid="restore-file"
            className="field"
            type="file"
            accept=".zip,application/zip"
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (!file) return
              void restore(file).catch((caught: unknown) => setError(text(caught)))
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
            <p className="text-sm leading-relaxed">Type delete to erase statements, recordings, and music on this device.</p>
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
                    setMessage('Everything in IntentJot was deleted on this device.')
                  })
                  .catch((caught: unknown) => setError(text(caught)))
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
      </Panel>
      <InstallCard />
      <Panel className="grid gap-3">
        <h2 className="text-xl font-semibold">About</h2>
        <p className="leading-relaxed">Write statements that start with “It is my intention to…”, listen once a day, pause to picture the result, then take one action.</p>
        <p className="leading-relaxed">{STICK_LINE}</p>
        <p className="leading-relaxed">{DISCLAIMER}</p>
        <p>
          <a className="font-semibold text-accenttext" href={METHOD_URL} target="_blank" rel="noreferrer">
            Joe Wooten’s note on intention statements
          </a>
        </p>
        <p className="text-sm leading-relaxed text-mist">
          There is no account and no server. Statements, recordings, and music stay on this device. Bundled music is generated in the app. Natural voices are Piper models downloaded only when you ask. See the credits file in the project for licenses.
        </p>
        <p className="text-sm leading-relaxed text-mist">
          Screen-locked playback uses the audio file and the media controls. iPhone can still stop audio if the app is swiped away. A reminder cannot be guaranteed in the background.
        </p>
        <p className="font-mono text-sm text-faint">Listened {formatClock(store.listens.reduce((sum, day) => sum + day.seconds, 0))} across {store.listens.length} days</p>
      </Panel>
      {message ? (
        <p role="status" className="text-mist">
          {message}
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

function text(error: unknown): string {
  return error instanceof Error ? error.message : 'That could not be finished.'
}
