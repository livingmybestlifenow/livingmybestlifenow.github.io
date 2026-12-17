import { useEffect } from 'react'
import { audioRunning, playAlert } from './sounds'
import { useStore } from './store'

const HEARD_KEY = 'routinejot-due-heard'

function readHeard(): Set<string> {
  try {
    const raw = sessionStorage.getItem(HEARD_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((item) => typeof item === 'string'))
  } catch {
    return new Set()
  }
}

function remember(ids: string[]) {
  const next = readHeard()
  for (const id of ids) next.add(id)
  try {
    sessionStorage.setItem(HEARD_KEY, JSON.stringify([...next]))
  } catch {
    /* private mode */
  }
}

/** Plays the selected alert once, while this page is open, for routines that just became due. */
export function useDueChime(dueIds: string[]) {
  const pro = useStore().settings.pro
  const key = dueIds.join('|')
  useEffect(() => {
    const ids = key ? key.split('|') : []
    const fresh = ids.filter((id) => !readHeard().has(id))
    if (!fresh.length) return
    let cancel = false
    let started = false
    const run = () => {
      if (cancel || started) return
      started = true
      void playAlert(pro)
        .then(() => {
          if (!cancel) remember(ids)
        })
        .catch(() => {
          started = false
        })
    }
    if (audioRunning()) {
      run()
      return () => {
        cancel = true
      }
    }
    const main = document.querySelector('main')
    if (!main) return
    const onGesture = () => run()
    main.addEventListener('pointerdown', onGesture)
    return () => {
      cancel = true
      main.removeEventListener('pointerdown', onGesture)
    }
  }, [key, pro])
}
