import { formatWhen } from '../format'
import { InstallBanner } from '../install'
import { localDate, streakCount, weekMarks } from '../logic'
import { useStore } from '../store'
import { METHOD_URL, STICK_LINE } from '../types'
import { Panel, Wordmark } from '../ui'

export function TodayScreen({ goListen, goMore }: { goListen: () => void; goMore: () => void }) {
  const { areas, statements, actions, listens } = useStore()
  const today = localDate()
  const dates = listens.map((day) => day.date)
  const streak = streakCount(dates, today)
  const marks = weekMarks(dates, today)
  const action = actions.find((item) => item.date === today)
  const voiced = statements.filter((statement) => statement.voice.kind !== 'none').length
  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <header>
        <Wordmark className="text-2xl" />
        <h1 className="mt-4 text-3xl font-semibold tracking-tight">Today</h1>
        <p className="mt-2 leading-relaxed text-mist">Write a few intention statements, listen with music, pause to picture the result, then pick one action.</p>
      </header>
      <InstallBanner onOpen={goMore} />
      <Panel>
        <p className="text-sm font-semibold text-mist">Streak</p>
        <p className="mt-1 font-mono text-4xl font-semibold" data-testid="streak-count">
          {streak}
        </p>
        <p className="text-mist">{streak === 1 ? 'day listened' : 'days listened'}</p>
        <div className="mt-4 grid grid-cols-7 gap-2" aria-hidden="true">
          {marks.map((mark) => (
            <div key={mark.date} className="grid justify-items-center gap-1">
              <span className={mark.on ? 'size-3 rounded-full bg-accent' : 'size-3 rounded-full border border-line'} />
              <span className="text-[10px] text-faint">{mark.date.slice(8)}</span>
            </div>
          ))}
        </div>
        <p className="mt-3 text-sm text-mist">{dates.includes(today) ? 'You listened today.' : 'A listen today keeps the streak.'}</p>
      </Panel>
      <button type="button" data-testid="go-listen" className="min-h-14 rounded-2xl bg-accent px-4 text-lg font-semibold text-ink" onClick={goListen}>
        {voiced ? 'Listen now' : 'Add words, then listen'}
      </button>
      <Panel>
        <h2 className="text-xl font-semibold">One action for today</h2>
        {action ? <p className="mt-2 leading-relaxed">{action.text}</p> : <p className="mt-2 leading-relaxed text-mist">After you listen, IntentJot can hold one action for this date.</p>}
      </Panel>
      <Panel>
        <h2 className="text-xl font-semibold">Life areas</h2>
        <ul className="mt-3 grid gap-2">
          {areas
            .slice()
            .sort((a, b) => a.order - b.order)
            .map((area) => {
              const count = statements.filter((statement) => statement.areaId === area.id).length
              return (
                <li key={area.id} className="flex items-center justify-between gap-3 rounded-2xl bg-panel2 px-3 py-3">
                  <span className="font-semibold">{area.name}</span>
                  <span className="text-sm text-mist">{count}</span>
                </li>
              )
            })}
        </ul>
      </Panel>
      {actions.length ? (
        <Panel>
          <h2 className="text-xl font-semibold">Recent actions</h2>
          <ul className="mt-3 grid gap-2">
            {actions
              .slice()
              .sort((a, b) => b.createdAt - a.createdAt)
              .slice(0, 5)
              .map((item) => (
                <li key={item.id}>
                  <p className="text-sm text-mist">{formatWhen(item.createdAt)}</p>
                  <p>{item.text}</p>
                </li>
              ))}
          </ul>
        </Panel>
      ) : null}
      <p className="text-sm leading-relaxed text-faint">
        {STICK_LINE}{' '}
        <a className="font-semibold text-accenttext" href={METHOD_URL} target="_blank" rel="noreferrer">
          Joe Wooten’s note on intention statements
        </a>
      </p>
    </div>
  )
}
