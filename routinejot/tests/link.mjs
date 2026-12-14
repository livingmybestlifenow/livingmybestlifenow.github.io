// Two browsers: desktop QR, phone scan, sync, unlink.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import http from 'node:http'
import crypto from 'node:crypto'
import { mkdir } from 'node:fs/promises'

const require = createRequire(import.meta.url)
const { chromium, devices } = require('playwright-core')

const HTTP_PORT = 8808
const RELAY_PORT = 8809
const ORIGIN = `http://127.0.0.1:${HTTP_PORT}`
const RELAY = `ws://127.0.0.1:${RELAY_PORT}`
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'
const DESKTOP_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function readFrame(peer) {
  const buf = peer.buf
  if (buf.length < 2) return null
  const opcode = buf[0] & 0x0f
  const masked = (buf[1] & 0x80) !== 0
  let length = buf[1] & 0x7f
  let offset = 2
  if (length === 126) {
    if (buf.length < 4) return null
    length = buf.readUInt16BE(2)
    offset = 4
  } else if (length === 127) return null
  const maskLen = masked ? 4 : 0
  if (buf.length < offset + maskLen + length) return null
  let payload = buf.subarray(offset + maskLen, offset + maskLen + length)
  if (masked) {
    const mask = buf.subarray(offset, offset + 4)
    payload = Buffer.from(payload)
    for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4]
  }
  peer.buf = buf.subarray(offset + maskLen + length)
  return { opcode, payload }
}

function writeText(socket, text) {
  const payload = Buffer.from(text)
  const header = payload.length < 126
    ? Buffer.from([0x81, payload.length])
    : Buffer.from([0x81, 126, (payload.length >> 8) & 0xff, payload.length & 0xff])
  socket.write(Buffer.concat([header, payload]))
}

function startRelay(port) {
  const rooms = new Map()
  const server = http.createServer((_req, res) => {
    res.writeHead(426)
    res.end('websocket required')
  })
  server.on('upgrade', (req, socket) => {
    const match = String(req.url || '').match(/^\/room\/([a-f0-9]{32})(?:\?persist=1)?$/)
    const key = req.headers['sec-websocket-key']
    if (!match || !key) {
      socket.end('HTTP/1.1 404 Not Found\r\n\r\n')
      return
    }
    const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
    const peers = rooms.get(match[1]) || []
    if (peers.length >= 2) {
      socket.end()
      return
    }
    const peer = { socket, buf: Buffer.alloc(0) }
    peers.push(peer)
    rooms.set(match[1], peers)
    socket.on('data', (chunk) => {
      peer.buf = Buffer.concat([peer.buf, chunk])
      for (;;) {
        const frame = readFrame(peer)
        if (!frame) break
        if (frame.opcode === 8) {
          socket.end()
          return
        }
        if (frame.opcode !== 1) continue
        const text = frame.payload.toString('utf8')
        let message
        try { message = JSON.parse(text) } catch { socket.end(); return }
        if (!message || typeof message.t !== 'string') {
          socket.end()
          return
        }
        if (message.t === 'ping') {
          writeText(socket, JSON.stringify({ t: 'pong' }))
          continue
        }
        if (!['offer', 'answer', 'ice', 'pake', 'mac'].includes(message.t)) {
          socket.end()
          return
        }
        for (const other of peers) if (other !== peer) writeText(other.socket, text)
      }
    })
    const drop = () => {
      const left = (rooms.get(match[1]) || []).filter((item) => item !== peer)
      if (left.length) rooms.set(match[1], left)
      else rooms.delete(match[1])
    }
    socket.on('end', drop)
    socket.on('close', drop)
    socket.on('error', drop)
  })
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)))
}

const httpServer = spawn('python3', ['-m', 'http.server', String(HTTP_PORT), '--bind', '127.0.0.1'], {
  cwd: new URL('../..', import.meta.url),
  stdio: 'ignore',
})
const relay = await startRelay(RELAY_PORT)
const browser = await chromium.launch({
  executablePath: '/usr/local/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-features=WebRtcHideLocalIpsWithMdns'],
})

async function waitUp() {
  for (let i = 0; i < 40; i += 1) {
    try {
      if ((await fetch(`${ORIGIN}/routinejot/`)).ok) return
    } catch {
      /* starting */
    }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  throw new Error('routinejot did not start')
}

async function onboard(page, template) {
  await page.goto(`${ORIGIN}/routinejot/`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('app-ready').waitFor({ timeout: 15000 })
  if (await page.getByTestId('onboard-next').count()) {
    await page.getByTestId('onboard-next').click()
    await page.getByTestId('onboard-skip').click()
    await page.getByTestId(`template-${template}`).click()
  }
  await page.getByTestId('app-ready').waitFor()
}

try {
  await waitUp()
  await mkdir('/opt/cursor/artifacts', { recursive: true })
  const deskContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    userAgent: DESKTOP_UA,
    locale: 'en-US',
    serviceWorkers: 'allow',
  })
  await deskContext.addInitScript((url) => {
    window.__ROUTINEJOT_RELAY_URL = url
  }, RELAY)
  const desk = await deskContext.newPage()
  const deskErrors = []
  desk.on('pageerror', (error) => deskErrors.push(error.message))
  await onboard(desk, 'evening')
  await desk.getByTestId('link-code').waitFor({ timeout: 15000 })
  const shown = (await desk.getByTestId('link-code').innerText()).replace(/\s/g, '')
  assert(/^[A-HJ-NP-Z2-9]{3}-[A-HJ-NP-Z2-9]{3}$/.test(shown), shown)
  await desk.waitForFunction(() => {
    const img = document.querySelector('[data-testid=link-qr]')
    return img instanceof HTMLImageElement && img.naturalWidth > 0
  })
  const qr = await desk.evaluate(() => {
    const img = document.querySelector('[data-testid=link-qr]')
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(img, 0, 0)
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
    return { url: img.src, width: canvas.width, height: canvas.height, pixels: Array.from(image.data) }
  })
  const { default: jsQR } = await import('jsqr')
  const decoded = jsQR(Uint8ClampedArray.from(qr.pixels), qr.width, qr.height)?.data || ''
  assert(decoded.startsWith(`routinejot:${shown.replace('-', '')}.`), decoded)

  const phoneContext = await browser.newContext({
    ...devices['Pixel 7'],
    userAgent: ANDROID,
    locale: 'en-US',
    serviceWorkers: 'allow',
  })
  await phoneContext.addInitScript((url) => {
    window.__ROUTINEJOT_RELAY_URL = url
  }, RELAY)
  const phone = await phoneContext.newPage()
  const phoneErrors = []
  phone.on('pageerror', (error) => phoneErrors.push(error.message))
  await onboard(phone, 'morning')
  await phone.getByTestId('task-title').fill('From the phone')
  await phone.getByTestId('task-add').click()
  await phone.getByText('From the phone', { exact: true }).waitFor()
  await phone.evaluate(async (url) => {
    const img = new Image()
    img.src = url
    await img.decode()
    const board = Object.assign(document.createElement('canvas'), { width: 360, height: 360 })
    const btx = board.getContext('2d')
    const draw = () => {
      btx.fillStyle = '#fff'
      btx.fillRect(0, 0, 360, 360)
      btx.drawImage(img, 40, 40, 280, 280)
    }
    draw()
    setInterval(draw, 80)
    navigator.mediaDevices.getUserMedia = async () => board.captureStream(12)
  }, qr.url)
  await phone.getByTestId('tab-more').click()
  await phone.getByTestId('link-open').click()
  await phone.getByTestId('link-scan-guide').waitFor()
  await phone.screenshot({ path: '/opt/cursor/artifacts/routinejot-link-phone-scan.png' })
  await phone.getByTestId('link-confirm').waitFor({ timeout: 15000 })
  await phone.getByTestId('link-confirm').click()
  await desk.getByText('From the phone', { exact: true }).waitFor({ timeout: 25000 })
  await desk.screenshot({ path: '/opt/cursor/artifacts/routinejot-link-desktop.png' })
  await phone.getByTestId('link-status').waitFor({ timeout: 20000 })
  await phone.screenshot({ path: '/opt/cursor/artifacts/routinejot-link-phone.png' })

  await desk.getByTestId('link-qr-dialog').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
  if (await desk.getByTestId('link-qr-dialog').count()) {
    await desk.getByRole('button', { name: 'Cancel' }).click()
  }
  await desk.getByTestId('task-title').fill('From the desk')
  await desk.getByTestId('task-add').click()
  await desk.getByText('From the desk', { exact: true }).waitFor()
  await phone.getByTestId('tab-today').click()
  await phone.getByText('From the desk', { exact: true }).waitFor({ timeout: 20000 })

  await desk.getByTestId('link-unlink').click()
  await desk.getByText('Unlinked').waitFor()
  await desk.getByTestId('task-title').fill('After unlink')
  await desk.getByTestId('task-add').click()
  await desk.getByText('After unlink', { exact: true }).waitFor()
  await phone.waitForTimeout(2500)
  assert((await phone.getByText('After unlink', { exact: true }).count()) === 0, 'unlinked desktop change reached the phone')
  assert(deskErrors.length === 0, deskErrors.join('\n'))
  assert(phoneErrors.length === 0, phoneErrors.join('\n'))
  console.log('link check ok', { code: shown })
} finally {
  await browser.close()
  relay.close()
  httpServer.kill()
}
