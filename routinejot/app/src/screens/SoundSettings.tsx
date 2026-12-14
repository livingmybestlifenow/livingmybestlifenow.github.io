import { useState } from 'react'
import { deliverFile } from '../share'
import { playSound, soundFile } from '../sounds'
import { useStore } from '../store'
import { SOUND_CHOICES, soundFor, soundIsFree, type SoundId } from '../tiers'
import { Button, message, ProMark } from '../ui'

export function SoundSettings() {
  const { settings, updateSettings } = useStore()
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  function choose(id: SoundId, group: 'calm' | 'alert') {
    if (!settings.pro && !soundIsFree(id)) {
      setNotice('That sound is part of Pro.')
      return
    }
    setNotice(null)
    void updateSettings(group === 'calm' ? { calmSound: id } : { alertSound: id })
  }

  async function preview(id: SoundId) {
    if (!settings.pro && !soundIsFree(id)) {
      setNotice('That sound is part of Pro.')
      return
    }
    setNotice(null)
    await playSound(id, settings.soundVolume)
  }

  async function save(id: SoundId) {
    if (!settings.pro && !soundIsFree(id)) {
      setNotice('That sound is part of Pro.')
      return
    }
    const file = soundFile(id)
    const result = await deliverFile(file.name, file.blob)
    if (result !== 'canceled') setNotice(`${file.name} saved. It stays in your files until you set it as a sound in Clock or Calendar.`)
  }

  return (
    <section className="page grid gap-3 p-4" data-testid="sound-settings">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Sounds</h2>
        <button
          type="button"
          role="switch"
          aria-checked={settings.soundOn}
          data-testid="sound-off"
          className={settings.soundOn ? 'min-h-12 rounded-full bg-accent px-4 font-semibold text-ink' : 'min-h-12 rounded-full border border-line px-4 font-semibold'}
          onClick={() => void updateSettings({ soundOn: !settings.soundOn })}
        >
          {settings.soundOn ? 'On' : 'Off'}
        </button>
      </div>
      <label className="grid gap-2">
        <span className="text-sm font-semibold text-mist">Volume</span>
        <input
          data-testid="sound-volume"
          className="min-h-12"
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={settings.soundVolume}
          onChange={(event) => void updateSettings({ soundVolume: Number(event.target.value) })}
        />
      </label>
      <p className="text-sm leading-relaxed text-mist">
        Lumen plays when a routine’s clock time arrives while RoutineJot is open. Spark plays when a step timer finishes. The timer and this cue run only while the page is open. Free includes Lumen and Spark.
      </p>
      {(['calm', 'alert'] as const).map((group) => (
        <div key={group} className="grid gap-2">
          <h3 className="font-semibold">{group === 'calm' ? 'Calm' : 'Alert'}</h3>
          {SOUND_CHOICES.filter((sound) => sound.group === group).map((sound) => {
            const selected = (group === 'calm' ? settings.calmSound : settings.alertSound) === sound.id
            const active = soundFor(settings.pro, group === 'calm' ? settings.calmSound : settings.alertSound, group) === sound.id
            return (
              <div key={sound.id} className="grid gap-2 rounded-2xl border border-line p-3" data-testid={`sound-${sound.id}`}>
                <div className="flex items-center justify-between gap-2">
                  <button type="button" className="min-h-12 text-left font-semibold" aria-pressed={selected} onClick={() => choose(sound.id, group)}>
                    {sound.name}
                    <span className="mt-1 block text-sm font-normal text-mist">{sound.detail}</span>
                  </button>
                  {sound.free ? null : <ProMark />}
                </div>
                {active && settings.soundOn ? <p className="text-sm text-sage">In use</p> : null}
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="secondary" data-testid={`sound-preview-${sound.id}`} onClick={() => void preview(sound.id).catch((caught: unknown) => setError(message(caught)))}>
                    Preview
                  </Button>
                  <Button variant="secondary" data-testid={`sound-save-${sound.id}`} onClick={() => void save(sound.id).catch((caught: unknown) => setError(message(caught)))}>
                    Save to phone
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      ))}
      <p className="text-sm leading-relaxed text-mist">
        Save to phone writes a short WAV file, about 6 to 12 seconds, made to loop quietly at the ends. On a Samsung phone it usually lands in Downloads, or the share sheet if the phone offers one. To use it as an alarm, ringtone, or calendar notification, open Clock or Calendar, edit the alarm or event, and look for a way to pick a sound from your files. The menu names differ by phone and by One UI version. RoutineJot does not set that alarm for you.
      </p>
      {notice ? <p className="text-sm leading-relaxed text-mist">{notice} {notice.includes('Pro') ? 'Turn Pro on in More to try it. Nothing is charged.' : ''}</p> : null}
      {error ? <p className="text-sm text-bad">{error}</p> : null}
    </section>
  )
}
