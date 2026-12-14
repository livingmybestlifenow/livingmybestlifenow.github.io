import { useState } from 'react'
import { usePrint } from '../print'
import { useStore } from '../store'
import { canPrint } from '../tiers'
import { PillarEditor } from './PillarEditor'
import { WeekPanel } from './WeekPanel'

export function PlanScreen() {
  const store = useStore()
  const { request } = usePrint()
  const [notice, setNotice] = useState<string | null>(null)
  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <h1 className="text-3xl font-semibold tracking-tight">Plan</h1>
      <button
        type="button"
        data-testid="print-plan"
        className="no-print min-h-12 justify-self-start font-semibold text-accenttext"
        onClick={() => {
          if (!canPrint(store.settings.pro, 'plan')) {
            setNotice('Printing the plan is part of Pro.')
            return
          }
          setNotice(null)
          request({ kind: 'plan' })
        }}
      >
        Print plan
      </button>
      {notice ? <p className="no-print text-sm text-mist">{notice} Turn Pro on in More to try it. Nothing is charged.</p> : null}
      <p className="leading-relaxed text-mist">A value and a few goals for each part of life. The week sits on top of that.</p>
      <PillarEditor showPlan />
      <WeekPanel part="plan" />
    </div>
  )
}
