import { describe, expect, it } from 'vitest'
import { csvFilename, receiptsToCsv } from './csv'
import type { Receipt } from './types'
import {
  CHANNEL_LABEL,
  DESKTOP_DB,
  DISCARD_KEY,
  KEEP_KEY,
  PHONE_DB,
  chooseRecord,
  chunkText,
  collectChunk,
  decodeLink,
  diffRecords,
  encodeLink,
  importLinkKey,
  isDesktopClient,
  linkEnabled,
  openMessage,
  randomKey,
  randomRoom,
  recordTime,
  relayWebSocket,
  sealMessage,
  shouldDelete,
  snapshotFrom,
} from './sync-protocol'

const receipt: Receipt = {
  id: 'r1',
  createdAt: 10,
  updatedAt: 10,
  amountCents: 1840,
  date: '2026-11-26',
  vendor: 'Cafe Phone',
  category: 'meals',
  note: 'shift',
  verified: true,
  photoId: 'p1',
  ocrSnippet: '',
  glare: false,
  blur: false,
}

describe('desktop link rules', () => {
  it('hides the link until a relay is set and keeps StubJot names', () => {
    expect(linkEnabled('')).toBe(false)
    expect(linkEnabled('   ')).toBe(false)
    expect(linkEnabled('wss://triplog-relay.example.workers.dev')).toBe(true)
    expect(CHANNEL_LABEL).toBe('stubjot-sync')
    expect(DESKTOP_DB).toBe('stubjot-desktop-link')
    expect(PHONE_DB).toBe('stubjot')
    expect(KEEP_KEY.startsWith('stubjot-')).toBe(true)
    expect(DISCARD_KEY.startsWith('stubjot-')).toBe(true)
    expect(relayWebSocket('', randomRoom())).toBe('')
    const room = 'ab'.repeat(16)
    expect(relayWebSocket('wss://triplog-relay.example.workers.dev/', room)).toBe(
      `wss://triplog-relay.example.workers.dev/room/${room}`,
    )
    expect(relayWebSocket('ws://127.0.0.1:8793', room)).toBe(`ws://127.0.0.1:8793/room/${room}`)
    expect(relayWebSocket('https://evil.example', 'short')).toBe('')
  })

  it('seals a message with the key from the QR code', async () => {
    const room = randomRoom()
    const keyBytes = randomKey()
    const packed = encodeLink(room, keyBytes)
    expect(packed.startsWith('stubjot:')).toBe(true)
    expect(decodeLink(packed)).toMatchObject({ room })
    expect(decodeLink('triplog:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')).toBeNull()
    const key = await importLinkKey(keyBytes)
    const sealed = await sealMessage(key, { kind: 'ping', at: 5 })
    expect(JSON.parse(sealed).ct.length).toBeGreaterThan(10)
    expect(await openMessage(key, sealed)).toEqual({ kind: 'ping', at: 5 })
    const other = await importLinkKey(randomKey())
    await expect(openMessage(other, sealed)).rejects.toThrow()
    const parts = chunkText(sealed, 20)
    const pending = new Map()
    let joined: string | null = null
    for (const part of parts) joined = collectChunk(pending, part) || joined
    expect(joined).toBe(sealed)
  })

  it('lets a newer edit win and lets the phone win a tie', () => {
    const older = { id: 'a', vendor: 'Old', updatedAt: 10 }
    const newer = { id: 'a', vendor: 'New', updatedAt: 20 }
    expect(chooseRecord(older, newer, 'phone').record?.vendor).toBe('New')
    expect(chooseRecord(newer, older, 'desktop').take).toBe(false)
    const onPhone = { id: 'a', vendor: 'from-phone', updatedAt: 20 }
    const onDesk = { id: 'a', vendor: 'from-desk', updatedAt: 20 }
    expect(chooseRecord(onPhone, onDesk, 'phone').take).toBe(false)
    expect(chooseRecord(onDesk, onPhone, 'desktop').record?.vendor).toBe('from-phone')
    expect(recordTime({ createdAt: 4 })).toBe(4)
    expect(recordTime({})).toBe(0)
    expect(shouldDelete({ updatedAt: 5 }, 9, 'phone')).toBe(true)
    expect(shouldDelete({ updatedAt: 9 }, 9, 'phone')).toBe(false)
    expect(shouldDelete({ updatedAt: 9 }, 9, 'desktop')).toBe(true)
  })

  it('leaves receipt photos out of the snapshot unless the phone includes them', () => {
    const photo = { id: 'p1', width: 1, height: 1, createdAt: 3, type: 'image/png', data: 'aaaa' }
    const quiet = snapshotFrom([receipt], [photo], false, 50)
    expect(quiet.includePhotos).toBe(false)
    expect(quiet.photos).toEqual([])
    expect(quiet.receipts[0]?.photoId).toBe('p1')
    expect(quiet.receipts[0]?.vendor).toBe('Cafe Phone')
    const loud = snapshotFrom([receipt], [photo], true, 50)
    expect(loud.photos).toHaveLength(1)
    const diff = diffRecords(new Map([['receipts:r1', 10]]), [{ ...receipt, updatedAt: 12, vendor: 'Cafe Phone Edited' }], 'receipts')
    expect(diff.puts.map((row) => row.vendor)).toEqual(['Cafe Phone Edited'])
    expect(diff.deletes).toEqual([])
    const removed = diffRecords(new Map([['receipts:r1', 12]]), [], 'receipts')
    expect(removed.deletes).toEqual(['r1'])
  })

  it('exports the desktop copy with the stubjot- filename', () => {
    const shot = snapshotFrom([receipt], [], false)
    const csv = receiptsToCsv(shot.receipts)
    expect(csvFilename().startsWith('stubjot-')).toBe(true)
    expect(csv).toContain('Cafe Phone')
    expect(csv).toContain('18.40')
    expect(isDesktopClient({ userAgent: 'Mozilla/5.0 (Windows NT 10.0)', width: 1280, maxTouchPoints: 0 })).toBe(true)
    expect(isDesktopClient({ userAgent: 'Mozilla/5.0 (Linux; Android 14)', width: 1280, maxTouchPoints: 5 })).toBe(false)
    expect(isDesktopClient({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', width: 390, maxTouchPoints: 5 })).toBe(false)
  })

})
