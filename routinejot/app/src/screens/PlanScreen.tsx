import { PillarEditor } from './PillarEditor'
import { WeekPanel } from './WeekPanel'

export function PlanScreen() {
  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <h1 className="text-3xl font-semibold tracking-tight">Plan</h1>
      <p className="leading-relaxed text-mist">A value and a few goals for each part of life. The week sits on top of that.</p>
      <PillarEditor showPlan />
      <WeekPanel part="plan" />
    </div>
  )
}
