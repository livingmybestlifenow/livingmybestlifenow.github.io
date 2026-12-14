import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { PrintDocument, type PrintJob } from './screens/PrintDocument'

type PrintApi = {
  job: PrintJob
  request: (job: PrintJob) => void
}

const PrintContext = createContext<PrintApi | null>(null)

export function PrintProvider({ children }: { children: ReactNode }) {
  const [job, setJob] = useState<PrintJob>({ kind: 'day', date: '' })
  const [pending, setPending] = useState(0)
  const [armed, setArmed] = useState(false)

  useEffect(() => {
    if (!pending) return
    const id = window.setTimeout(() => window.print(), 60)
    return () => window.clearTimeout(id)
  }, [pending, job])

  return (
    <PrintContext.Provider value={{ job, request: (next) => { setJob(next); setArmed(true); setPending((count) => count + 1) } }}>
      {children}
      {armed ? <PrintDocument job={job} /> : null}
    </PrintContext.Provider>
  )
}

export function usePrint(): PrintApi {
  const value = useContext(PrintContext)
  if (!value) throw new Error('Printing is unavailable.')
  return value
}
