import { useNav } from '../App'
import { APP_NAME, DISCLAIMER } from '../types'

export function AboutScreen() {
  const nav = useNav()
  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <button type="button" data-testid="screen-back" className="min-h-12 justify-self-start font-semibold text-accenttext" onClick={nav.back}>
        Back
      </button>
      <h1 className="text-3xl font-semibold tracking-tight">About</h1>
      <p className="text-lg leading-relaxed">
        {APP_NAME} is a paper-style day planner. Values and goals sit under a few life pillars. The week has a focus. The day has routines, a short task list, and notes.
      </p>
      <p className="leading-relaxed">
        A routine is an ordered checklist, such as Morning or Evening. Tie a new step to something you already do: after the current step, name the next one, and where or when it happens. Keep a two-minute version so a hard day still counts. Write who you are becoming in plain words. If a day slips, the next planned day is the one that matters. Progress keeps a streak beside that count. One missed planned day leaves it in place. After a few days away, opening the app shows a short welcome, once.
      </p>
      <p className="leading-relaxed">
        Tasks use A, B, and C, then a number, so the page reads A1, A2, B1. You can mark a task done, in progress, delegated, or deleted. Forwarding moves it to the day you pick.
      </p>
      <h2 className="text-xl font-semibold">Reminders</h2>
      <p className="leading-relaxed">
        A website cannot reliably schedule a notification for later, especially on iPhone, and it cannot ring while the app is closed. {APP_NAME} shows what is due when you open it. Download a calendar file of your routines, with a reminder on each event, so the phone’s calendar app does the ringing. Whether that alarm actually fires depends on the calendar app.
      </p>
      <h2 className="text-xl font-semibold">Your data</h2>
      <p className="leading-relaxed">
        There is no account, no server, and no analytics. Routines, tasks, notes, and check marks stay in this browser. Export a CSV or a JSON backup whenever you want. The step timer runs only while the page is open. Storage can still be cleared by the browser if the device is low on space; a backup is the copy that is yours.
      </p>
      <p className="leading-relaxed">{DISCLAIMER}</p>
      <p className="text-sm leading-relaxed text-faint">Sandbox build. The Pro switch does not take payment.</p>
    </div>
  )
}
