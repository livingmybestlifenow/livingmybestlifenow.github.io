# RoutineJot

A paper-style day planner that stays on this device. Life pillars hold a value and a few goals. Routines are ordered checklists inside the day. Tasks are numbered A1, A2, B1. Notes are a blank page.

RoutineJot is a personal planning notebook, not medical, financial, legal, or spiritual advice.

## Install

Open `/routinejot/` in Chrome or Edge, then install the app. On iPhone, open it in Safari and use Share → Add to Home Screen. After the first load it works offline.

## Free and Pro

There is no payment in this sandbox. **More** has a switch that turns Pro on for a local test.

Free:

- All life pillars. You can rename, reorder, add, and delete them.
- Unlimited daily tasks. Notes up to 500 characters each (`FREE_NOTE_CHAR_LIMIT`). A note that is already longer is kept whole.
- 3 routines (`FREE_ROUTINE_LIMIT` in `app/src/tiers.ts`).
- 5 tracked habits (`FREE_HABIT_LIMIT`). A tracked habit is a routine step you mark for the progress count.
- CSV export, JSON backup, and restore.
- Streaks for tracked habits and for days with a check mark, a finished task, or a note. One missed day does not clear a streak. Two in a row start it over. The best run and the total stay.
- A calendar file (`.ics`) of routines that have a clock time.

Pro (local flag only):

- Unlimited routines, tracked habits, and notes.
- Step timers.
- The weekly plan and the weekly review.
- A closer look at the last 7 days.
- Night themes, and the other soft themes. Free includes paper plus floral, bold, and Dawn.

## Installed app

The home-screen icon opens the same page. The service worker takes control without navigating the window during startup. Navigating from inside service-worker activation leaves an installed Android app on the splash screen.

## Streaks and coming back

Progress shows a streak for each tracked habit, and a streak for days you left a mark on the page. Both are counted from records already stored. A single missed day does not clear the current run. Two missed days in a row do. The best run and the total stay on the card, so a break does not wipe what you have already done. The same numbers are on Free and Pro.

The count is not saved on its own. Check marks, finished tasks, and notes in a CSV or JSON backup are enough to show the same streaks again. The CSV also includes the last day the app was opened and the day a welcome note was closed, under `visit` rows. A JSON backup includes those dates as `presence`.

If you open the app after 3 days away (`WELCOME_GAP_DAYS` in `app/src/streak.ts`), a short note appears once. It can be closed. It offers today’s page, and the two-minute version of a habit when one is written. A quiet tone plays only if the sound volume is up. The note stays closed for that return, including after a reload.

## Known limits

- **Reminders.** A website cannot reliably schedule a notification for later, and it cannot ring while the app is closed. iPhone does not support scheduled notifications for a site. RoutineJot shows what is due when you open it. The calendar file is included on Free and asks the phone’s calendar app to ring. That alarm only happens if the calendar honors it.
- **Step timer.** It counts only while the page is open. Leaving the page stops it. There is no background timer.
- **One device.** There is no account and no sync. A JSON backup is how you move a copy.
- **Browser storage.** The plan is written to IndexedDB as each change happens, and again when the app is hidden or closed. The screen you were on, and a routine you were editing, come back on the next open. A second copy of the plan is kept in the browser so a closed app can restore it. The phone is also asked to keep that storage. Browsers can still delete site data when storage is very low. Export a backup if the plan matters. The step you were checking stays; a running step timer does not keep counting after you leave.
- **Daily copies.** The first open of a day saves a copy on this device, and leaving the app can save again after an hour if the plan changed. Copies older than 30 days are removed. They stay on the phone. Download a backup file to keep one off the device. Filling gaps merges every chosen backup file and CSV with those copies and any leftover records. The newest copy of a record wins, and days that no source actually contains are left empty. This is on Free and Pro.
- **Offline.** The app shell is cached after the first successful load. The first visit needs a network.
- **Themes.** Paper is the default. Free also includes floral, bold, and Dawn, a soft blush theme. The other soft themes (Haze, Glaze, Candle, and Pebble) and the night versions need the Pro switch. Turning Pro off returns a locked theme to paper and keeps a free day theme.
- **Forwarding.** Forwarding a task moves it to the day you pick. The new day notes where it came from. The original day does not keep a second copy.
- **Calendar times.** Only routines with a clock time are included. The event uses the device’s local time, with no time zone in the file, so it stays on the clock you exported.
- **Sounds.** Tones are synthesized in the app. They play only while the page is open. Save to phone writes a WAV file you can set as an Android alarm or calendar tone. The phone, not RoutineJot, rings after you leave. Free includes one calm tone and one alert tone.
- **Printing.** The day page prints on US Letter paper. Week, plan, routines, and a date range are part of Pro. The printout hides the navigation and uses black text with light borders so it uses less ink.
