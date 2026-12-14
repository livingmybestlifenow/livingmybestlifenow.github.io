# RoutineJot

A paper-style day planner that stays on this device. Life pillars hold a value and a few goals. Routines are ordered checklists inside the day. Tasks are numbered A1, A2, B1. Notes are a blank page.

RoutineJot is a personal planning notebook, not medical, financial, legal, or spiritual advice.

## Install

Open `/routinejot/` in Chrome or Edge, then install the app. On iPhone, open it in Safari and use Share → Add to Home Screen. After the first load it works offline.

## Free and Pro

There is no payment in this sandbox. **More** has a switch that turns Pro on for a local test.

Free:

- All life pillars. You can rename, reorder, add, and delete them.
- Unlimited daily tasks and notes.
- 3 routines (`FREE_ROUTINE_LIMIT` in `app/src/tiers.ts`).
- 5 tracked habits (`FREE_HABIT_LIMIT`). A tracked habit is a routine step you mark for the progress count.
- CSV export, JSON backup, and restore.
- Link a phone and a computer. The phone keeps the plan. The same relay the mileage app uses only introduces the two browsers.

Pro (local flag only):

- Unlimited routines and tracked habits.
- Step timers.
- The weekly plan and the weekly review.
- A closer look at the last 7 days.
- Light and dark themes. Free stays on the paper theme.
- A calendar file (`.ics`) of routines that have a clock time.

## Known limits

- **Reminders.** A website cannot reliably schedule a notification for later, and it cannot ring while the app is closed. iPhone does not support scheduled notifications for a site. RoutineJot shows what is due when you open it. The calendar file asks the phone’s calendar app to ring. That alarm only happens if the calendar honors it.
- **Step timer.** It counts only while the page is open. Leaving the page stops it. There is no background timer.
- **Phone and computer.** There is no account. While both are open they stay in step over a direct encrypted connection. The relay only forwards the introduction (session descriptions, network candidates, and the pairing handshake). It does not see the plan. A change made on the computer stays on the computer until the phone has saved it. Unlink stops the connection. A JSON backup is still how you keep a file copy.
- **Same Wi-Fi.** If the phone and the computer cannot connect directly, use the same Wi-Fi and try again. There is no relay of the plan itself.
- **Browser storage.** Data lives in IndexedDB on this device. Browsers can still delete site data when storage is low. Export a backup if the plan matters.
- **Offline.** The app shell is cached after the first successful load. The first visit needs a network.
- **Themes.** Dark mode is part of the Pro test switch. Turning Pro off returns to the paper theme.
- **Forwarding.** Forwarding a task moves it to the day you pick. The new day notes where it came from. The original day does not keep a second copy.
- **Calendar times.** Only routines with a clock time are included. The event uses the device’s local time, with no time zone in the file, so it stays on the clock you exported.
