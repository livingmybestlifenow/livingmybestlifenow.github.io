import { useState } from 'react'
import { ListenScreen } from './screens/ListenScreen'
import { MoreScreen } from './screens/MoreScreen'
import { TodayScreen } from './screens/TodayScreen'
import { WordsScreen } from './screens/WordsScreen'
import { StoreProvider, useStore } from './store'
import { DISCLAIMER } from './types'
import { Wordmark } from './ui'

type Tab = 'today' | 'words' | 'listen' | 'more'

const TABS: { id: Tab; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'words', label: 'Words' },
  { id: 'listen', label: 'Listen' },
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
  const { ready, error } = useStore()
  const [tab, setTab] = useState<Tab>('today')
  if (!ready) {
    return (
      <p className="px-4 pt-8 text-bad" role="alert">
        {error ?? 'Opening IntentJot on this device…'}
      </p>
    )
  }
  return (
    <div className="mx-auto min-h-dvh max-w-5xl md:grid md:grid-cols-[220px_minmax(0,1fr)]" data-testid="app-ready">
      <aside className="hidden px-4 pt-8 md:block">
        <Wordmark className="text-2xl" />
        <p className="mt-2 text-sm leading-relaxed text-mist">Intention statements on this device.</p>
        <nav className="mt-6 grid gap-2" aria-label="Primary">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={
                tab === item.id
                  ? 'min-h-12 rounded-2xl bg-panel px-3 text-left font-semibold text-accenttext'
                  : 'min-h-12 rounded-2xl px-3 text-left font-medium'
              }
            >
              {item.label}
            </button>
          ))}
        </nav>
      </aside>
      <main className="px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-28 md:pb-10">
        {tab === 'today' ? <TodayScreen goListen={() => setTab('listen')} goMore={() => setTab('more')} /> : null}
        {tab === 'words' ? <WordsScreen /> : null}
        {tab === 'listen' ? <ListenScreen /> : null}
        {tab === 'more' ? <MoreScreen /> : null}
        <p className="mx-auto mt-8 max-w-xl text-sm leading-relaxed text-faint" data-testid="disclaimer">
          {DISCLAIMER}
        </p>
      </main>
      <nav className="tabbar" aria-label="Primary">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            data-testid={`tab-${item.id}`}
            onClick={() => setTab(item.id)}
            className={
              tab === item.id
                ? 'flex min-h-12 items-center justify-center text-xs font-semibold text-accenttext'
                : 'flex min-h-12 items-center justify-center text-xs font-medium text-mist'
            }
          >
            {item.label}
          </button>
        ))}
      </nav>
    </div>
  )
}
