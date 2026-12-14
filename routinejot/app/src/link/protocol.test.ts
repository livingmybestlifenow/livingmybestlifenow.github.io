import { describe, expect, it } from 'vitest'
import { beginSpake, bytesToHex, spake2Fixture } from './pake'
import {
  activeRelay,
  chooseRelay,
  chunkText,
  collectChunk,
  createPairing,
  encodePairingQr,
  formatPairCode,
  formatRefreshCountdown,
  importLinkKey,
  isDesktopClient,
  normalizePairCode,
  openMessage,
  PAIRING_KEEP_MS,
  pairingUsable,
  parsePairing,
  persistentRoom,
  randomPairCode,
  refreshDelay,
  relayWebSocket,
  roomFromCode,
  ROOM_TTL_MS,
  sealMessage,
  chooseRecord,
  shouldDelete,
} from './protocol'

describe('routinejot link protocol', () => {
  it('keeps a short code free of lookalike characters', () => {
    const code = randomPairCode()
    expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/)
    expect(formatPairCode(` ${code.slice(0, 3).toLowerCase()}-${code.slice(3)} `)).toBe(formatPairCode(code))
    expect(normalizePairCode('K7P-4QX')).toBe('K7P4QX')
    expect(normalizePairCode('K7P-0QX')).toBe('')
    expect(normalizePairCode('K7P-LQX')).toBe('')
  })

  it('refuses a TripLog code and an expired RoutineJot code', async () => {
    const code = randomPairCode()
    const exp = Date.now() + 60_000
    const qr = encodePairingQr(code, exp)
    expect(parsePairing(qr, exp - 1)).toMatchObject({ ok: true, code: normalizePairCode(code) })
    expect(parsePairing(qr, exp + 1)).toMatchObject({ ok: false, reason: 'expired' })
    expect(parsePairing('triplog:K7P4QX.abc')).toMatchObject({ ok: false, reason: 'foreign' })
    expect(parsePairing('k7p-4qx')).toMatchObject({ ok: true, code: 'K7P4QX', expiresAt: 0 })
    expect(await roomFromCode(code)).toBe(await roomFromCode(formatPairCode(code)))
    expect(await roomFromCode(code)).not.toBe(await roomFromCode('ZZZZZZ'))
  })

  it('derives a daily room from the saved secret', async () => {
    const pairing = createPairing(1_000)
    expect(pairing.until - pairing.createdAt).toBe(PAIRING_KEEP_MS)
    expect(pairingUsable(pairing, pairing.until - 1, true)).toBe(true)
    expect(pairingUsable(pairing, pairing.until + 1, true)).toBe(false)
    expect(pairingUsable(pairing, pairing.until + 1, false)).toBe(true)
    const room = await persistentRoom(pairing.secret, Date.UTC(2026, 5, 2))
    expect(room).toBe(await persistentRoom(pairing.secret, Date.UTC(2026, 5, 2, 18)))
    expect(room).not.toBe(await persistentRoom(pairing.secret, Date.UTC(2026, 5, 3)))
    expect(room).toMatch(/^[a-f0-9]{32}$/)
  })

  it('builds a relay socket the existing worker accepts', () => {
    const room = 'ab'.repeat(16)
    expect(relayWebSocket('wss://triplog-relay.example.workers.dev', room)).toBe(`wss://triplog-relay.example.workers.dev/room/${room}`)
    expect(relayWebSocket('wss://triplog-relay.example.workers.dev', room, true)).toContain('?persist=1')
    expect(relayWebSocket('', room)).toBe('')
    expect(chooseRelay('ws://127.0.0.1:8799', 'wss://triplog-relay.example.workers.dev')).toBe('ws://127.0.0.1:8799')
    expect(chooseRelay('wss://evil.example', 'wss://triplog-relay.example.workers.dev')).toBe('wss://triplog-relay.example.workers.dev')
    expect(activeRelay('127.0.0.1', 'ws://127.0.0.1:9')).toBe('ws://127.0.0.1:9')
    expect(activeRelay('livingmybestlifenow.github.io', 'ws://127.0.0.1:9')).toBe('wss://triplog-relay.joesnicnacs.workers.dev')
    expect(refreshDelay(ROOM_TTL_MS)).toBe(ROOM_TTL_MS - 5000)
    expect(formatRefreshCountdown(61_000)).toBe('Refreshes in 1:01')
  })

  it('matches the SPAKE2 test vector and rejects a wrong code', async () => {
    const got = await spake2Fixture({
      w: 0x2ee57912099d31560b3a44b1184b9b4866e904c49d12ac5042c97dca461b1a5fn,
      x: 0x43dd0fd7215bdcb482879fca3220c6a968e66d70b1356cac18bb26c84a78d729n,
      y: 0xdcb60106f276b02606d8ef0a328c02e4b629f84f89786af5befb0bc75b6e66ben,
      idA: 'server',
      idB: 'client',
    })
    expect(bytesToHex(got.pA)).toBe('04a56fa807caaa53a4d28dbb9853b9815c61a411118a6fe516a8798434751470f9010153ac33d0d5f2047ffdb1a3e42c9b4e6be662766e1eeb4116988ede5f912c')
    expect(bytesToHex(got.K)).toBe('0412af7e89717850671913e6b469ace67bd90a4df8ce45c2af19010175e37eed69f75897996d539356e2fa6a406d528501f907e04d97515fbe83db277b715d3325')
    expect(bytesToHex(got.macA)).toBe('58ad4aa88e0b60d5061eb6b5dd93e80d9c4f00d127c65b3b35b1b5281fee38f0')
    const desk = await beginSpake('desktop', 'K7P4QX')
    const phone = await beginSpake('phone', 'K7P4QX')
    const wrong = await beginSpake('phone', 'K7P4QY')
    const fromDesk = await desk.finish(phone.point)
    const fromPhone = await phone.finish(desk.point)
    const fromWrong = await wrong.finish(desk.point)
    expect(fromDesk.matches(fromPhone.confirm)).toBe(true)
    expect(fromPhone.matches(fromDesk.confirm)).toBe(true)
    expect(fromDesk.matches(fromWrong.confirm)).toBe(false)
    expect([...fromDesk.aes]).toEqual([...fromPhone.aes])
    expect(desk.point).toMatch(/^[A-Za-z0-9_-]{80,120}$/)
    expect(fromDesk.confirm).toMatch(/^[A-Za-z0-9_-]{40,80}$/)
  })

  it('seals planner payloads and lets the phone win a tie', async () => {
    const key = await importLinkKey(crypto.getRandomValues(new Uint8Array(32)))
    const packed = await sealMessage(key, { kind: 'ping', at: 5 })
    expect(await openMessage(key, packed)).toEqual({ kind: 'ping', at: 5 })
    const parts = chunkText(packed, 20)
    const pending = new Map<string, { n: number; parts: string[] }>()
    let joined: string | null = null
    for (const part of parts) joined = collectChunk(pending, part) || joined
    expect(joined).toBe(packed)
    expect(chooseRecord({ name: 'Desk' }, { name: 'Phone' }, 20, 20, 'phone').take).toBe(false)
    expect(chooseRecord({ name: 'Desk' }, { name: 'Phone' }, 20, 20, 'desktop').record).toEqual({ name: 'Phone' })
    expect(chooseRecord({ name: 'Old' }, { name: 'New' }, 10, 20, 'phone').record).toEqual({ name: 'New' })
    expect(shouldDelete(9, 9, 'phone', true)).toBe(false)
    expect(shouldDelete(9, 9, 'desktop', true)).toBe(true)
    expect(isDesktopClient({ userAgent: 'Mozilla/5.0 (Linux; Android 14) Mobile', width: 1400 })).toBe(false)
    expect(isDesktopClient({ userAgent: 'Mozilla/5.0 (Windows NT 10.0)', width: 1280 })).toBe(true)
  })
})
