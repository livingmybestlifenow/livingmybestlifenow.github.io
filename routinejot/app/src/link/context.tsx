import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { pickSnapshot } from '../backup'
import { setLinkObserver, useStore } from '../store'
import { linkEngine, type LinkView } from './engine'

type LinkActions = {
  view: LinkView
  openCode: () => void
  closeDialog: () => void
  newCode: () => void
  openScan: () => void
  showManual: () => void
  submitCode: (text: string) => void
  cancelConfirm: () => void
  confirmLink: () => void
  unlink: () => void
  setVideo: (node: HTMLVideoElement | null) => void
}

const LinkContext = createContext<LinkActions | null>(null)

export function LinkProvider({ children }: { children: ReactNode }) {
  const store = useStore()
  const engine = useMemo(() => linkEngine(), [])
  const storeRef = useRef(store)
  storeRef.current = store
  const [view, setView] = useState<LinkView>(() => engine.snapshot())

  useEffect(() => engine.subscribe(setView), [engine])

  useEffect(() => {
    engine.setHooks({
      read: () => pickSnapshot(storeRef.current),
      applySynced: (job) => storeRef.current.applySynced(job),
    })
    setLinkObserver((snapshot) => engine.observe(snapshot))
    engine.observe(pickSnapshot(storeRef.current))
    engine.start()
    return () => setLinkObserver(null)
  }, [engine])

  const openCode = useCallback(() => void engine.openCode(), [engine])
  const closeDialog = useCallback(() => engine.closeDialog(), [engine])
  const newCode = useCallback(() => void engine.newCode(), [engine])
  const openScan = useCallback(() => engine.openScan(), [engine])
  const showManual = useCallback(() => engine.showManual(), [engine])
  const submitCode = useCallback((text: string) => engine.submitCode(text), [engine])
  const cancelConfirm = useCallback(() => engine.cancelConfirm(), [engine])
  const confirmLink = useCallback(() => engine.confirmLink(), [engine])
  const unlink = useCallback(() => void engine.unlink(), [engine])
  const setVideo = useCallback((node: HTMLVideoElement | null) => engine.setVideo(node), [engine])
  const actions = useMemo<LinkActions>(
    () => ({ view, openCode, closeDialog, newCode, openScan, showManual, submitCode, cancelConfirm, confirmLink, unlink, setVideo }),
    [view, openCode, closeDialog, newCode, openScan, showManual, submitCode, cancelConfirm, confirmLink, unlink, setVideo],
  )

  return <LinkContext.Provider value={actions}>{children}</LinkContext.Provider>
}

export function useLink(): LinkActions {
  const value = useContext(LinkContext)
  if (!value) throw new Error('The phone link is unavailable.')
  return value
}
