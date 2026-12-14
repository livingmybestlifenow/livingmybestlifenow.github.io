import { describe, expect, it } from 'vitest'
import { rms, resampleLinear, trimSilenceRange } from './audio'
import { parseBackup } from './backup'
import { statementsToCsv } from './csv'
import {
  activeRepeats,
  buildTimeline,
  isBlankWording,
  statementCardText,
  cacheKey,
  editStatement,
  effectivePause,
  localDate,
  musicForSession,
  musicGainAt,
  musicTailSeconds,
  CLICK_FADE_SEC,
  orderedForSession,
  pauseSeconds,
  previousDate,
  reorder,
  shuffleIds,
  streakCount,
} from './logic'
import { renderPad } from './music'
import { icsReminder } from './reminder'
import { allows, canAddStatement, FREE_STATEMENTS_PER_AREA, PRO_FLAGS } from './tiers'
import { DEFAULT_SETTINGS, INTENT_PREFIX, type Statement } from './types'
import { phonemesFor, speak } from './voice/builtin'
import { decodeWav, encodeWav } from './wav'
import { unzipStore, zipStore } from './zip'

function statement(patch: Partial<Statement> = {}): Statement {
  return {
    id: 's1',
    areaId: 'a1',
    text: `${INTENT_PREFIX}rest`,
    versions: [],
    voice: { kind: 'builtin' },
    pause: null,
    repeats: null,
    order: 0,
    createdAt: 1,
    updatedAt: 1,
    ...patch,
  }
}

describe('intention practice', () => {
  it('treats a bare intention opening as empty', () => {
    expect(isBlankWording('')).toBe(true)
    expect(isBlankWording('  It is my intention to  ')).toBe(true)
    expect(isBlankWording('It is my intention to notice one good thing')).toBe(false)
    expect(statementCardText('It is my intention to')).toBe('(empty, tap to write)')
    expect(statementCardText('It is my intention to rest')).toBe('It is my intention to rest')
  })

  it('keeps a dated wording history when the text changes', () => {
    const next = editStatement(statement(), { text: `${INTENT_PREFIX}walk` }, 50)
    expect(next.text).toBe(`${INTENT_PREFIX}walk`)
    expect(next.versions).toEqual([{ text: `${INTENT_PREFIX}rest`, at: 1 }])
    const same = editStatement(next, { voice: { kind: 'builtin' } }, 80)
    expect(same.versions).toHaveLength(1)
  })

  it('counts a streak through today or yesterday', () => {
    const today = '2026-12-12'
    expect(streakCount(['2026-12-10', '2026-12-11', '2026-12-12'], today)).toBe(3)
    expect(streakCount(['2026-12-10', '2026-12-11'], today)).toBe(2)
    expect(streakCount(['2026-12-09'], today)).toBe(0)
    expect(previousDate('2026-03-01')).toBe('2026-02-28')
    expect(localDate(Date.UTC(2026, 5, 15, 12))).toMatch(/2026-06-1[45]/)
  })

  it('pauses for the session or the statement', () => {
    expect(pauseSeconds({ kind: 'off' })).toBe(0)
    expect(pauseSeconds({ kind: 'short' })).toBe(3)
    expect(pauseSeconds({ kind: 'medium' })).toBe(7)
    expect(pauseSeconds({ kind: 'long' })).toBe(15)
    expect(pauseSeconds({ kind: 'custom', seconds: 400 })).toBe(120)
    const settings = { ...DEFAULT_SETTINGS, pause: { kind: 'short' as const } }
    expect(effectivePause(statement(), settings).kind).toBe('short')
    expect(effectivePause(statement({ pause: { kind: 'long' } }), settings).kind).toBe('long')
    expect(activeRepeats(9)).toBe(5)
  })

  it('places each statement, then its pause, on a timeline', () => {
    const timeline = buildTimeline(
      [
        { id: 'a', text: 'one', duration: 2, pause: 3 },
        { id: 'b', text: 'two', duration: 1, pause: 0 },
      ],
      1.2,
    )
    expect(timeline.segments[0]).toMatchObject({ start: 0, voiceEnd: 2, end: 5 })
    expect(timeline.segments[1]).toMatchObject({ start: 5, voiceEnd: 6, end: 6 })
    expect(timeline.total).toBeCloseTo(7.2)
    const spans = timeline.segments.map((segment) => ({ start: segment.start, end: segment.voiceEnd }))
    const options = { volume: 0.4, duck: true, duckLevel: 0.22, fadeIn: 0, fadeOut: 0, attack: 0, release: 0 }
    expect(musicGainAt(1, timeline.total, spans, options)).toBeCloseTo(0.4 * 0.22)
    expect(musicGainAt(3, timeline.total, spans, options)).toBeCloseTo(0.4)
  })

  it('lets a song finish the loop that is already playing', () => {
    const fiveMinutes = 5 * 60
    const song = 2 * 60
    const finish = musicTailSeconds({ statementsEnd: fiveMinutes, songLength: song, ending: 'finish', fadeSec: 2 })
    expect(finish.tail).toBeCloseTo(60)
    expect(finish.total).toBeCloseTo(6 * 60)
    expect(finish.endFade).toBeCloseTo(CLICK_FADE_SEC)
    const exact = musicTailSeconds({ statementsEnd: 4 * 60, songLength: song, ending: 'finish', fadeSec: 2 })
    expect(exact.tail).toBeCloseTo(CLICK_FADE_SEC)
    const fade = musicTailSeconds({ statementsEnd: fiveMinutes, songLength: song, ending: 'fade', fadeSec: 2 })
    expect(fade.tail).toBeCloseTo(2)
    expect(fade.endFade).toBeCloseTo(2)
    const capped = musicTailSeconds({ statementsEnd: 19 * 60 + 50, songLength: song, ending: 'finish', fadeSec: 2, maxTotal: 20 * 60 })
    expect(capped.total).toBeLessThanOrEqual(20 * 60)
    expect(capped.tail).toBeLessThanOrEqual(song)
    const repeated = buildTimeline(
      [
        { id: 'a', text: 'one', duration: 10, pause: 3 },
        { id: 'a', text: 'one', duration: 10, pause: 3 },
      ],
      0,
    )
    const withRepeats = musicTailSeconds({ statementsEnd: repeated.total, songLength: song, ending: 'finish', fadeSec: 2 })
    expect(repeated.total).toBe(26)
    expect(withRepeats.total).toBeCloseTo(26 + (song - 26))
    expect(withRepeats.total * 2).not.toBeCloseTo(withRepeats.total)
    const spans = [{ start: 0, end: fiveMinutes - 7 }]
    const full = { volume: 0.4, duck: true, duckLevel: 0.22, fadeIn: 0, fadeOut: finish.endFade, attack: 0, release: 0.45 }
    expect(musicGainAt(fiveMinutes + 30, finish.total, spans, full)).toBeCloseTo(0.4)
    expect(musicGainAt(finish.total - 0.01, finish.total, spans, full)).toBeLessThan(0.04)
  })

  it('shuffles without dropping statements and reorders areas', () => {
    const rows = [statement({ id: 'a', order: 0 }), statement({ id: 'b', order: 1 }), statement({ id: 'c', order: 2 })]
    const shuffled = orderedForSession(rows, { ...DEFAULT_SETTINGS, shuffle: true }, 7)
    expect(shuffled.map((row) => row.id).sort()).toEqual(['a', 'b', 'c'])
    expect(shuffleIds(['a', 'b', 'c'], 3)).toHaveLength(3)
    expect(reorder(rows, 'a', 1).map((row) => row.id)).toEqual(['b', 'a', 'c'])
  })

  it('keeps imported music behind Pro and caps free statements', () => {
    expect(allows(false, 'recordVoice')).toBe(false)
    expect(allows(true, 'audioExport')).toBe(true)
    expect(allows(true, 'importMusic')).toBe(true)
    expect(Object.keys(PRO_FLAGS)).toEqual(['recordVoice', 'importMusic', 'audioExport', 'unlimitedStatements'])
    expect(canAddStatement(false, FREE_STATEMENTS_PER_AREA - 1)).toBe(true)
    expect(canAddStatement(false, FREE_STATEMENTS_PER_AREA)).toBe(false)
    expect(canAddStatement(true, 40)).toBe(true)
    expect(FREE_STATEMENTS_PER_AREA).toBe(3)
    const file = { ...DEFAULT_SETTINGS, pro: false, music: { kind: 'file' as const, blobId: 'm', name: 'song.mp3' } }
    expect(musicForSession(file)).toEqual({ kind: 'pad', id: 'dawn' })
    expect(musicForSession({ ...file, pro: true }).kind).toBe('file')
  })

  it('speaks with the built-in voice and trims silence', () => {
    expect(phonemesFor('it is my intention to walk').slice(0, 2)).toEqual(['ih', 't'])
    const audio = speak('It is my intention to rest', 22050)
    expect(audio.length).toBeGreaterThan(22050 * 0.6)
    expect(rms(audio)).toBeGreaterThan(0.01)
    const padded = new Float32Array(22050)
    padded.set(audio.subarray(0, 4000), 8000)
    const range = trimSilenceRange(padded, 22050, 0.01)
    expect(range.start).toBeGreaterThan(1000)
    expect(range.end).toBeLessThan(padded.length)
    const resampled = resampleLinear(audio, 22050, 11025)
    expect(resampled.length).toBeCloseTo(audio.length / 2, -1)
  })

  it('round-trips wav, zip, csv, and a calendar reminder', () => {
    const tone = speak('hello', 8000)
    const decoded = decodeWav(encodeWav(tone, 8000))
    expect(decoded.sampleRate).toBe(8000)
    expect(decoded.samples.length).toBe(tone.length)
    const zip = zipStore([
      { name: 'backup.json', data: new TextEncoder().encode('{"app":"intentjot"}') },
      { name: 'audio/one', data: Uint8Array.of(1, 2, 3) },
    ])
    const entries = unzipStore(zip)
    expect(entries.map((entry) => entry.name)).toEqual(['backup.json', 'audio/one'])
    expect(Array.from(entries[1].data)).toEqual([1, 2, 3])
    const csv = statementsToCsv([{ id: 'a1', name: 'Health', order: 0, createdAt: 1 }], [statement({ text: 'It is my intention to "grow"' })])
    expect(csv).toContain('Health')
    expect(csv).toContain('"It is my intention to ""grow"""')
    const ics = icsReminder(7, 30, new Date(2026, 11, 12, 8, 0, 0))
    expect(ics).toContain('RRULE:FREQ=DAILY')
    expect(ics).toContain('DTSTART:20261213T073000')
    const pad = renderPad('hearth', 22050, 8)
    expect(pad.length).toBe(22050 * 8)
    expect(rms(pad)).toBeGreaterThan(0.02)
    let peak = 0
    for (let index = 0; index < pad.length; index += 1) peak = Math.max(peak, pad[index])
    expect(peak).toBeLessThan(0.6)
    expect(cacheKey('voice', 'same')).toBe(cacheKey('voice', 'same'))
  })

  it('rejects a backup that is not from IntentJot', () => {
    const zip = zipStore([{ name: 'backup.json', data: new TextEncoder().encode('{"app":"other","version":1}') }])
    expect(() => parseBackup(zip)).toThrow(/IntentJot/)
  })
})
