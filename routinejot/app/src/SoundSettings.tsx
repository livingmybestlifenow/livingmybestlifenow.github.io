import { useState } from 'react'
import { deliverFile } from './share'
import {
  effectiveSoundId,
  playSound,
  playTimerChime,
  readSoundPrefs,
  soundFilename,
  soundToWav,
  soundsOf,
  updateSoundPrefs,
  type SoundKind,
  type SoundPrefs,
  type SoundSpec,
} from './sounds'
import { canUseSound } from './tiers'
import { useStore } from './store'
import { message, ProMark } from './ui'

export function SoundSettings() {
  const pro = useStore().settings.pro
  const [prefs, setPrefs] = useState<SoundPrefs>(() => readSoundPrefs())
  const [notice, setNotice] = useState<string | null>(null)
  const calmId = effectiveSoundId(pro, prefs, 'calm')
  const alertId = effectiveSoundId(pro, prefs, 'alert')

  function commit(patch: Partial<SoundPrefs>) {
    setPrefs(updateSoundPrefs(patch))
  }

  async function preview(spec: SoundSpec) {
    if (!canUseSound(pro, spec.id, spec.kind)) {
      setNotice(`${spec.label} is part of Pro. Turn Pro on above to try it. Nothing is charged.`)
      return
    }
    setNotice(null)
    try {
      await playSound(spec.id, prefs.volume)
    } catch (caught) {
      setNotice(message(caught))
    }
  }

  async function save(spec: SoundSpec) {
    if (!canUseSound(pro, spec.id, spec.kind)) {
      setNotice(`${spec.label} is part of Pro. Turn Pro on above to try it. Nothing is charged.`)
      return
    }
    setNotice(null)
    try {
      const result = await deliverFile(soundFilename(spec.id), soundToWav(spec.id))
      if (result !== 'canceled') {
        setNotice('WAV saved. On Android, open Clock or your calendar, choose the alarm sound, and pick this file. The phone uses its own volume.')
      }
    } catch (caught) {
      setNotice(message(caught))
    }
  }

  return (
    <section className="page grid gap-4 p-4" data-testid="sound-settings">
      <div className="grid gap-2">
        <h2 className="text-xl font-semibold">Sounds</h2>
        <p className="text-sm leading-relaxed text-mist">
          Tones are made in this app. Nothing is downloaded. Free includes Soft bell and Clear ping. The rest are part of Pro. A finished step timer uses the tone you pick. Something that is due plays the alert once, and only while this page is open.
        </p>
      </div>
      <div className="grid gap-2">
        <label className="grid gap-2" htmlFor="sound-volume">
          <span className="text-sm font-semibold text-mist">Preview volume</span>
          <input
            id="sound-volume"
            data-testid="sound-volume"
            className="min-h-12 accent-accent"
            type="range"
            min={0}
            max={100}
            value={Math.round(prefs.volume * 100)}
            onChange={(event) => commit({ volume: Number(event.target.value) / 100 })}
          />
        </label>
        <button
          type="button"
          data-testid="sound-preview"
          className="min-h-12 rounded-2xl fill-accent px-4 text-sm font-semibold"
          onClick={() => {
            setNotice(null)
            void playTimerChime(pro).catch((caught: unknown) => setNotice(message(caught)))
          }}
        >
          Preview volume
        </button>
        <p className="text-sm leading-relaxed text-mist">This slider is only for tones inside RoutineJot. A saved file is a normal level so the phone can use it as an alarm.</p>
      </div>
      <div className="grid gap-2">
        <h3 className="font-semibold">When a step timer finishes</h3>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            data-testid="sound-timer-calm"
            aria-pressed={prefs.timerUses === 'calm'}
            className={prefs.timerUses === 'calm' ? 'min-h-12 rounded-2xl fill-accent font-semibold' : 'min-h-12 rounded-2xl border border-line font-semibold text-cream'}
            onClick={() => commit({ timerUses: 'calm' })}
          >
            Calm tone
          </button>
          <button
            type="button"
            data-testid="sound-timer-alert"
            aria-pressed={prefs.timerUses === 'alert'}
            className={prefs.timerUses === 'alert' ? 'min-h-12 rounded-2xl fill-accent font-semibold' : 'min-h-12 rounded-2xl border border-line font-semibold text-cream'}
            onClick={() => commit({ timerUses: 'alert' })}
          >
            Alert tone
          </button>
        </div>
      </div>
      <SoundGroup kind="calm" title="Calm" selected={calmId} pro={pro} onPreview={preview} onSave={save} onSelect={(id) => commit({ calmId: id })} />
      <SoundGroup kind="alert" title="Alert" selected={alertId} pro={pro} onPreview={preview} onSave={save} onSelect={(id) => commit({ alertId: id })} />
      {notice ? (
        <p role="status" className="text-sm leading-relaxed text-mist" data-testid="sound-notice">
          {notice}
        </p>
      ) : null}
    </section>
  )
}

function SoundGroup({
  kind,
  title,
  selected,
  pro,
  onPreview,
  onSave,
  onSelect,
}: {
  kind: SoundKind
  title: string
  selected: string
  pro: boolean
  onPreview: (spec: SoundSpec) => void
  onSave: (spec: SoundSpec) => void
  onSelect: (id: string) => void
}) {
  return (
    <div className="grid gap-2" role="radiogroup" aria-label={`${title} tones`}>
      <h3 className="font-semibold">{title}</h3>
      {soundsOf(kind).map((spec) => {
        const locked = !canUseSound(pro, spec.id, spec.kind)
        const on = selected === spec.id
        return (
          <div key={spec.id} className={on ? 'grid gap-2 rounded-2xl border-2 border-accent p-3' : 'grid gap-2 rounded-2xl border border-line p-3'}>
            <button
              type="button"
              role="radio"
              aria-checked={on}
              aria-disabled={locked}
              data-testid={`sound-${spec.id}`}
              className="flex min-h-12 items-center justify-between gap-2 text-left"
              onClick={() => {
                if (locked) {
                  onPreview(spec)
                  return
                }
                onSelect(spec.id)
              }}
            >
              <span>
                <span className="block font-semibold">{spec.label}</span>
                <span className="mt-1 block text-sm leading-relaxed text-mist">{spec.detail}</span>
              </span>
              {locked ? <ProMark /> : null}
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" data-testid={`sound-preview-${spec.id}`} className="min-h-12 rounded-2xl border border-line px-3 text-sm font-semibold text-cream" onClick={() => onPreview(spec)}>
                Preview
              </button>
              <button type="button" data-testid={`sound-save-${spec.id}`} className="min-h-12 rounded-2xl border border-line px-3 text-sm font-semibold text-cream" onClick={() => void onSave(spec)}>
                Save to phone
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}
