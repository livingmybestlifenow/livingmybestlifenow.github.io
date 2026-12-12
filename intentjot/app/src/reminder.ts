import { STICK_LINE } from './types'

export function icsReminder(hour: number, minute: number, now = new Date()): string {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0)
  if (start.getTime() <= now.getTime()) start.setDate(start.getDate() + 1)
  const stamp = icsLocal(start)
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local'
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//IntentJot//Reminder//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:intentjot-daily-${stamp}@intentjot`,
    `DTSTAMP:${icsUtc(now)}`,
    `DTSTART:${stamp}`,
    'RRULE:FREQ=DAILY',
    'SUMMARY:Listen to your intention statements',
    `DESCRIPTION:${STICK_LINE} Open IntentJot. Time is the clock on the device that exported this file (${zone}).`,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n')
}

function icsLocal(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  const hour = String(date.getHours()).padStart(2, '0')
  const minute = String(date.getMinutes()).padStart(2, '0')
  return `${year}${month}${day}T${hour}${minute}00`
}

function icsUtc(date: Date): string {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  const hour = String(date.getUTCHours()).padStart(2, '0')
  const minute = String(date.getUTCMinutes()).padStart(2, '0')
  const second = String(date.getUTCSeconds()).padStart(2, '0')
  return `${year}${month}${day}T${hour}${minute}${second}Z`
}

export function nextReminder(hour: number, minute: number, now = Date.now()): number {
  const date = new Date(now)
  date.setSeconds(0, 0)
  date.setHours(hour, minute, 0, 0)
  if (date.getTime() <= now) date.setDate(date.getDate() + 1)
  return date.getTime()
}

export function triggerSupported(): boolean {
  return typeof window !== 'undefined' && 'TimestampTrigger' in window && 'Notification' in window && 'serviceWorker' in navigator
}

export async function scheduleTrigger(hour: number, minute: number): Promise<string> {
  if (!triggerSupported()) return 'This browser cannot schedule a notification for later.'
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return 'Notifications are blocked. A calendar reminder still works.'
  const Trigger = (window as unknown as { TimestampTrigger: new (timestamp: number) => unknown }).TimestampTrigger
  const registration = await navigator.serviceWorker.ready
  const when = nextReminder(hour, minute)
  await registration.showNotification('IntentJot', {
    body: 'Time to listen to your intention statements.',
    showTrigger: new Trigger(when),
  } as NotificationOptions)
  return 'A one-time reminder was scheduled on this device. It is easy for the browser to drop, and iPhone does not support it.'
}
