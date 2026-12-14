import { createContext, useContext, useState, type ReactNode } from 'react'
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
      <Shell />
    </StoreProvider>
  )
}

function Shell() {
  const { ready, error, settings } = useStore()
  const [tab, setTab] = useState<Tab>('today')
  const [overlay, setOverlay] = useState<Overlay>(null)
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

  const nav: NavValue = {
    tab,
    setTab: (next) => {
      setTab(next)
      setOverlay(null)
    },
    openMaster: () => setOverlay({ kind: 'master' }),
    openIdentity: () => setOverlay({ kind: 'identity' }),
    openAbout: () => setOverlay({ kind: 'about' }),
    openLearn: () => setOverlay({ kind: 'learn' }),
    openRoutine: (id) => setOverlay({ kind: 'routine', id }),
    back: () => setOverlay(null),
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
      <div className="mx-auto min-h-dvh max-w-5xl md:grid md:grid-cols-[220px_minmax(0,1fr)]" data-testid="app-ready">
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
        <main className="px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-28 md:pb-10">
          {error ? (
            <p role="alert" className="mb-4 text-bad">
              {error}
            </p>
          ) : null}
          {body}
          <p className="mx-auto mt-8 max-w-xl text-sm leading-relaxed text-faint">{DISCLAIMER}</p>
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
    </NavContext.Provider>
  )
}
