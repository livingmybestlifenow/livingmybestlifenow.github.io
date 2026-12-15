import { useEffect } from 'react'
import { localDate } from '../logic'
import { effectiveSoundId, playSound, readSoundPrefs } from '../sounds'
import { useStore } from '../store'
import { Button } from '../ui'

const playedWelcome = new Set<string>()

export function WelcomeBack() {
  const store = useStore()
  const offer = store.welcome
  const pro = store.settings.pro

  useEffect(() => {
    if (!offer) return
    document.querySelector<HTMLButtonElement>('[data-testid="welcome-today"]')?.focus()
  }, [offer])

  useEffect(() => {
    if (!offer) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') void store.dismissWelcome()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [offer, store])

  useEffect(() => {
    if (!offer) return
    const key = `${offer.awayDays}|${offer.line}`
    if (playedWelcome.has(key)) return
    const prefs = readSoundPrefs()
    if (prefs.volume <= 0) return
    playedWelcome.add(key)
    void playSound(effectiveSoundId(pro, prefs, 'calm'), Math.min(0.35, prefs.volume * 0.5)).catch(() => {
      /* a blocked tone should not get in the way of the note */
    })
  }, [offer, pro])

  if (!offer) return null

  function openToday() {
    if (store.place.overlay === 'routine') store.forgetRoutineDraft()
    store.rememberPlace({ ...store.place, tab: 'today', overlay: null, routineId: null, date: localDate() })
    void store.dismissWelcome()
  }

  return (
    <div className="welcome-overlay" data-testid="welcome-back" role="presentation">
      <section className="welcome-card page grid gap-4 p-6" role="dialog" aria-modal="true" aria-labelledby="welcome-title" aria-describedby="welcome-kept">
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm font-semibold text-mist">Welcome back</p>
          <button type="button" data-testid="welcome-dismiss" className="min-h-12 px-2 font-semibold text-accenttext" onClick={() => void store.dismissWelcome()}>
            Close
          </button>
        </div>
        <h2 id="welcome-title" className="text-3xl font-semibold leading-tight tracking-tight" data-testid="welcome-line">
          {offer.line}
        </h2>
        <p className="text-lg leading-relaxed" data-testid="welcome-away">
          {offer.away}
        </p>
        <p id="welcome-kept" className="leading-relaxed text-mist" data-testid="welcome-kept">
          {offer.kept}
        </p>
        {offer.suggestion ? (
          <p className="leading-relaxed text-sage" data-testid="welcome-two-minute">
            {offer.suggestion.stepLabel}: {offer.suggestion.twoMinute}
          </p>
        ) : null}
        <div className="grid gap-2">
          <Button data-testid="welcome-today" onClick={openToday}>
            Today&apos;s page
          </Button>
          {offer.suggestion ? (
            <Button variant="secondary" data-testid="welcome-small" onClick={openToday}>
              Start with two minutes
            </Button>
          ) : null}
        </div>
      </section>
    </div>
  )
}
