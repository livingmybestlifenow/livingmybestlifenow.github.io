import { describe, expect, it } from 'vitest'
import { DAILY_BACKUP_DAYS, expiredDates } from './dailyBackup'

describe('daily backups', () => {
  it('keeps 30 days and names the older ones', () => {
    const today = '2026-12-14'
    const kept = '2026-11-15'
    const older = '2026-11-14'
    expect(expiredDates([older, kept, today], today)).toEqual([older])
    expect(expiredDates([today], today, DAILY_BACKUP_DAYS)).toEqual([])
  })
})
