import { useNav } from '../App'
import { TaskBoard } from './TaskBoard'

export function MasterScreen() {
  const nav = useNav()
  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <button type="button" data-testid="screen-back" className="min-h-12 justify-self-start font-semibold text-accenttext" onClick={nav.back}>
        Back
      </button>
      <h1 className="text-3xl font-semibold tracking-tight">Master list</h1>
      <p className="leading-relaxed text-mist">Undated tasks. Schedule one when you know the day.</p>
      <TaskBoard date={null} />
    </div>
  )
}
