import { createContext, useContext, useEffect, type ReactNode } from 'react'
import type { ScreenPlace } from './types'
import { AboutScreen } from './screens/AboutScreen'
import { LearnScreen } from './screens/LearnScreen'
import { IdentityScreen } from './screens/IdentityScreen'
import { MasterScreen } from './screens/MasterScreen'
import { MoreScreen } from './screens/MoreScreen'
import { Onboarding } from './screens/Onboarding'
import { PlanScreen } from './screens/PlanScreen'
import { ProgressScreen } from './screens/ProgressScreen'
import { RoutineEditor } from './screens/RoutineEditor'
import { RoutinesScreen } from './screens/RoutinesScreen'
import { TodayScreen } from './screens/TodayScreen'
import { WelcomeBack } from './screens/WelcomeBack'
import { PrintRoot } from './PrintRoot'
import { LinkProvider } from './link/context'
import { LinkChrome } from './screens/LinkChrome'
import { StoreProvider, useStore } from './store'
import { DISCLAIMER } from './types'
import { Wordmark } from './ui'

type Tab = 'today' | 'routines' | 'plan' | 'progress' | 'more'
type Overlay = null | { kind: 'master' } | { kind: 'identity' } | { kind: 'about' } | { kind: 'learn' } | { kind: 'routine'; id: string | null }

type NavValue = {
  tab: Tab
  setTab: (tab: Tab) => void
  openMaster: () => void
  openIdentity: () => void
  openAbout: () => void
  openLearn: () => void
  openRoutine: (id: string | null) => void
  back: () => void
}

function overlayFrom(place: ScreenPlace): Overlay {
  if (place.overlay === 'master') return { kind: 'master' }
  if (place.overlay === 'identity') return { kind: 'identity' }
  if (place.overlay === 'about') return { kind: 'about' }
  if (place.overlay === 'learn') return { kind: 'learn' }
  if (place.overlay === 'routine') return { kind: 'routine', id: place.routineId }
  return null
}

const NavContext = createContext<NavValue | null>(null)

export function useNav(): NavValue {
  const value = useContext(NavContext)
  if (!value) throw new Error('Navigation is unavailable.')
  return value
}

const TABS: { id: Tab; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'routines', label: 'Routines' },
  { id: 'plan', label: 'Plan' },
  { id: 'progress', label: 'Progress' },
  { id: 'more', label: 'More' },
]

export function App() {
  return (
    <StoreProvider>
      <Root />
    </StoreProvider>
  )
}

function Root() {
  const { ready, error, settings } = useStore()
  if (!ready) {
    return (
      <p className="px-4 pt-8 text-lg" role="alert">
        {error ?? 'Opening RoutineJot on this device…'}
      </p>
    )
  }
  if (!settings.onboarded) {
    return (
      <div data-testid="app-ready">
        <Onboarding />
      </div>
    )
  }
  return (
    <LinkProvider>
      <ReadyShell />
      <LinkChrome />
    </LinkProvider>
  )
}

function fieldBeingEdited(): HTMLElement | null {
  const node = document.activeElement
  if (!(node instanceof HTMLElement)) return null
  if (!node.matches('input, textarea, select, [contenteditable="true"]')) return null
  return node
}

function scrollFieldIntoView(node: HTMLElement) {
  const viewport = window.visualViewport
  if (!viewport) {
    node.scrollIntoView({ block: 'center', inline: 'nearest' })
    return
  }
  const rect = node.getBoundingClientRect()
  const margin = 16
  if (rect.bottom > viewport.height - margin) window.scrollBy({ top: rect.bottom - (viewport.height - margin) })
  else if (rect.top < margin) window.scrollBy({ top: rect.top - margin })
}

function useKeyboardNav() {
  useEffect(() => {
    const root = document.documentElement
    const sync = () => {
      const field = fieldBeingEdited()
      const viewport = window.visualViewport
      const keyboard = viewport != null && window.innerHeight - viewport.height > 150
      root.classList.toggle('keyboard-open', Boolean(field) || keyboard)
      if (field) scrollFieldIntoView(field)
    }
    const onBlur = () => window.setTimeout(sync, 60)
    document.addEventListener('focusin', sync)
    document.addEventListener('focusout', onBlur)
    window.visualViewport?.addEventListener('resize', sync)
    window.visualViewport?.addEventListener('scroll', sync)
    return () => {
      root.classList.remove('keyboard-open')
      document.removeEventListener('focusin', sync)
      document.removeEventListener('focusout', onBlur)
      window.visualViewport?.removeEventListener('resize', sync)
      window.visualViewport?.removeEventListener('scroll', sync)
    }
  }, [])
}

function ReadyShell() {
  useKeyboardNav()
  const store = useStore()
  const { error, place, rememberPlace, forgetRoutineDraft } = store
  const tab = place.tab
  const overlay = overlayFrom(place)

  function leaveRoutine() {
    if (place.overlay === 'routine') forgetRoutineDraft()
  }

  const nav: NavValue = {
    tab,
    setTab: (next) => {
      leaveRoutine()
      rememberPlace({ ...place, tab: next, overlay: null, routineId: null })
    },
    openMaster: () => {
      leaveRoutine()
      rememberPlace({ ...place, overlay: 'master', routineId: null })
    },
    openIdentity: () => {
      leaveRoutine()
      rememberPlace({ ...place, overlay: 'identity', routineId: null })
    },
    openAbout: () => {
      leaveRoutine()
      rememberPlace({ ...place, overlay: 'about', routineId: null })
    },
    openRoutine: (id) => {
      if (place.overlay === 'routine' && place.routineId !== id) forgetRoutineDraft()
      rememberPlace({ ...place, tab: 'routines', overlay: 'routine', routineId: id })
    },
    openLearn: () => {
      leaveRoutine()
      rememberPlace({ ...place, overlay: 'learn', routineId: null })
    },
    back: () => {
      leaveRoutine()
      rememberPlace({ ...place, overlay: null, routineId: null })
    },
  }

  let body: ReactNode
  if (overlay?.kind === 'master') body = <MasterScreen />
  else if (overlay?.kind === 'identity') body = <IdentityScreen />
  else if (overlay?.kind === 'about') body = <AboutScreen />
  else if (overlay?.kind === 'learn') body = <LearnScreen />
  else if (overlay?.kind === 'routine') body = <RoutineEditor routineId={overlay.id} />
  else if (tab === 'today') body = <TodayScreen />
  else if (tab === 'routines') body = <RoutinesScreen />
  else if (tab === 'plan') body = <PlanScreen />
  else if (tab === 'progress') body = <ProgressScreen />
  else body = <MoreScreen />

  return (
    <NavContext.Provider value={nav}>
      <div className="screen-ui mx-auto min-h-dvh max-w-5xl md:grid md:grid-cols-[220px_minmax(0,1fr)]" data-testid="app-ready">
        <aside className="hidden px-4 pt-8 md:block">
          <Wordmark className="text-2xl" />
          <p className="mt-2 text-sm leading-relaxed text-mist">A paper planner for routines, on this device.</p>
          <nav className="mt-6 grid gap-2" aria-label="Primary">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => nav.setTab(item.id)}
                className={
                  tab === item.id && !overlay
                    ? 'min-h-12 rounded-2xl bg-paper px-3 text-left font-semibold text-accenttext'
                    : 'min-h-12 rounded-2xl px-3 text-left font-medium'
                }
              >
                {item.label}
              </button>
            ))}
          </nav>
        </aside>
        <main className="page-pad px-4 pt-[max(1rem,env(safe-area-inset-top))]">
          {error ? (
            <p role="alert" className="mb-4 text-bad">
              {error}
            </p>
          ) : null}
          {body}
          <p className="mx-auto mt-8 max-w-xl text-sm leading-relaxed text-faint" data-testid="disclaimer">{DISCLAIMER}</p>
        </main>
        <nav className="tabbar" aria-label="Tabs">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`tab-${item.id}`}
              onClick={() => nav.setTab(item.id)}
              className={
                tab === item.id && !overlay
                  ? 'flex min-h-12 items-center justify-center px-1 text-center text-xs font-semibold text-accenttext'
                  : 'flex min-h-12 items-center justify-center px-1 text-center text-xs font-medium text-mist'
              }
            >
              {item.label}
            </button>
          ))}
        </nav>
      </div>
      <WelcomeBack />
      <PrintRoot />
    </NavContext.Provider>
  )
}
