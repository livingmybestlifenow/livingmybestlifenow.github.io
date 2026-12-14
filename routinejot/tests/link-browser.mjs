// Phone and desktop link. Serves the built site and a local copy of the relay protocol.
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdir, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { signalAllowed } from '../../triplog-relay/src/protocol.js'

const require = createRequire(import.meta.url)
const { chromium, devices } = require('playwright-core')

const PORT = 8807
const ORIGIN = `http://127.0.0.1:${PORT}`
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const ARTIFACTS = '/opt/cursor/artifacts'
const MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function sendFrame(socket, text) {
  const payload = Buffer.from(text)
  const header = [0x81]
  if (payload.length < 126) header.push(payload.length)
  else header.push(126, payload.length >> 8, payload.length & 0xff)
  socket.write(Buffer.concat([Buffer.from(header), payload]))
}

function readFrames(buffer) {
  const frames = []
  let buf = buffer
  while (buf.length >= 2) {
    const lengthByte = buf[1] & 127
    let offset = 2
    let length = lengthByte
    if (lengthByte === 126) {
      if (buf.length < 4) break
      length = buf.readUInt16BE(2)
      offset = 4
    } else if (lengthByte === 127) {
      if (buf.length < 10) break
      length = Number(buf.readBigUInt64BE(2))
      offset = 10
    }
    const masked = (buf[1] & 0x80) !== 0
    if (buf.length < offset + (masked ? 4 : 0) + length) break
    const mask = masked ? buf.subarray(offset, offset + 4) : null
    offset += masked ? 4 : 0
    const payload = Buffer.from(buf.subarray(offset, offset + length))
    if (mask) for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4]
    frames.push({ opcode: buf[0] & 0x0f, payload })
    buf = buf.subarray(offset + length)
  }
  return { frames, rest: buf }
}

const rooms = new Map()
const relay = createServer((_req, res) => {
  res.writeHead(426)
  res.end('websocket required')
})
relay.on('upgrade', (req, socket) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1')
  const match = url.pathname.match(/^\/room\/([a-f0-9]{32})$/)
  const key = req.headers['sec-websocket-key']
  if (!match || typeof key !== 'string') {
    socket.end('HTTP/1.1 404 Not Found\r\n\r\n')
    return
  }
  const room = rooms.get(match[1]) || new Set()
  if (room.size >= 2) {
    socket.end('HTTP/1.1 409 Conflict\r\n\r\n')
    return
  }
  const accept = createHash('sha1').update(key + MAGIC).digest('base64')
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
  room.add(socket)
  rooms.set(match[1], room)
  let pending = Buffer.alloc(0)
  socket.on('data', (chunk) => {
    pending = Buffer.concat([pending, chunk])
    const read = readFrames(pending)
    pending = read.rest
    for (const frame of read.frames) {
      if (frame.opcode === 8) {
        socket.end()
        return
      }
      if (frame.opcode !== 1) continue
      const text = frame.payload.toString('utf8')
      if (!signalAllowed(text)) {
        console.error('relay rejected', text.slice(0, 80), 'len', text.length)
        socket.end()
        return
      }
      const message = JSON.parse(text)
      if (message.t === 'ping') {
        sendFrame(socket, JSON.stringify({ t: 'pong' }))
        continue
      }
      for (const other of room) if (other !== socket) sendFrame(other, text)
    }
  })
  const leave = () => {
    room.delete(socket)
    if (url.searchParams.get('persist') === '1') {
      for (const other of [...room]) {
        try { other.end() } catch { /* already gone */ }
      }
    }
    if (room.size === 0) rooms.delete(match[1])
  }
  socket.on('close', leave)
  socket.on('end', leave)
})

await new Promise((resolve) => relay.listen(0, '127.0.0.1', resolve))
const relayPort = relay.address().port
const relayUrl = `ws://127.0.0.1:${relayPort}`

const site = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], {
  cwd: REPO,
  stdio: ['ignore', 'pipe', 'pipe'],
})

async function waitForSite() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await fetch(`${ORIGIN}/routinejot/`)
      if (res.ok) return
    } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  throw new Error('Static server did not start')
}

async function onboard(page) {
  await page.goto(`${ORIGIN}/routinejot/`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('app-ready').waitFor({ timeout: 15000 })
  await page.getByTestId('onboard-next').click()
  await page.getByTestId('onboard-skip').click()
  await page.getByTestId('template-morning').click()
  await page.getByTestId('today-date').waitFor()
}

async function go(page, id, label) {
  const side = page.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: label })
  if (await side.isVisible().catch(() => false)) await side.click()
  else await page.getByTestId(`tab-${id}`).click()
}

async function addTask(page, title) {
  await go(page, 'today', 'Today')
  await page.getByTestId('task-title').fill(title)
  await page.getByTestId('task-add').click()
  await page.getByText(title, { exact: true }).waitFor()
}

const browser = await chromium.launch({
  executablePath: '/usr/local/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
})

try {
  await waitForSite()
  await mkdir(ARTIFACTS, { recursive: true })
  const desktop = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    locale: 'en-US',
    serviceWorkers: 'allow',
  })
  await desktop.addInitScript((url) => localStorage.setItem('routinejot-relay', url), relayUrl)
  const phone = await browser.newContext({
    ...devices['Pixel 7'],
    locale: 'en-US',
    serviceWorkers: 'allow',
  })
  await phone.addInitScript((url) => localStorage.setItem('routinejot-relay', url), relayUrl)
  const desk = await desktop.newPage()
  const handset = await phone.newPage()
  const errors = []
  for (const page of [desk, handset]) {
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') console.error('console', msg.text())
    })
  }

  await onboard(desk)
  await desk.getByTestId('link-qr-dialog').waitFor()
  await desk.getByRole('navigation', { name: 'Primary' }).waitFor()
  const wide = await desk.getByTestId('link-qr-dialog').boundingBox()
  assert(wide && wide.width <= 480 && wide.x > 80 && wide.x + wide.width < 1440, `wide dialog ${JSON.stringify(wide)}`)
  const overflow = await desk.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)
  assert(overflow, 'desktop page is wider than the viewport')
  await desk.screenshot({ path: path.join(ARTIFACTS, 'routinejot-link-desktop-qr.png') })

  await desk.setViewportSize({ width: 360, height: 800 })
  const narrow = await desk.getByTestId('link-qr-dialog').boundingBox()
  assert(narrow && narrow.x >= 0 && narrow.x + narrow.width <= 361, `narrow dialog ${JSON.stringify(narrow)}`)
  const narrowOverflow = await desk.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)
  assert(narrowOverflow, 'narrow desktop page is wider than the viewport')
  await desk.screenshot({ path: path.join(ARTIFACTS, 'routinejot-link-desktop-360.png') })
  await desk.setViewportSize({ width: 1440, height: 900 })

  await desk.getByTestId('link-code').filter({ hasText: /^[A-Z0-9]{3}-[A-Z0-9]{3}$/ }).waitFor()
  const codeText = (await desk.getByTestId('link-code').innerText()).trim()
  assert(/^[A-Z0-9]{3}-[A-Z0-9]{3}$/.test(codeText), codeText)
  const qr = await desk.getByTestId('link-qr').getAttribute('src')
  const decoded = await desk.evaluate(async (src) => {
    const image = new Image()
    image.src = src
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0)
    if (typeof BarcodeDetector !== 'function') return 'missing-detector'
    const codes = await new BarcodeDetector({ formats: ['qr_code'] }).detect(canvas)
    return codes[0]?.rawValue || ''
  }, qr)
  if (decoded !== 'missing-detector') assert(decoded.startsWith(`routinejot:${codeText.replace('-', '')}.`), decoded)

  await desk.getByTestId('link-close').click()
  await desk.getByTestId('link-qr-dialog').waitFor({ state: 'detached' })
  await addTask(desk, 'Desk errand')
  await go(desk, 'more', 'More')
  await desk.getByTestId('link-open-desktop').click()
  await desk.getByTestId('link-code').filter({ hasText: /^[A-Z0-9]{3}-[A-Z0-9]{3}$/ }).waitFor()
  const fresh = (await desk.getByTestId('link-code').innerText()).trim()

  await onboard(handset)
  await addTask(handset, 'Phone errand')
  await handset.getByTestId('tab-more').click()
  await handset.getByTestId('link-open-phone').click()
  await handset.getByTestId('link-scan-dialog').waitFor()
  await handset.screenshot({ path: path.join(ARTIFACTS, 'routinejot-link-phone-scan.png') })
  await handset.getByTestId('link-type').click()
  await handset.getByTestId('link-manual').fill(fresh.toLowerCase())
  await handset.getByTestId('link-manual-go').click()
  await handset.getByTestId('link-confirm-dialog').waitFor()
  await handset.screenshot({ path: path.join(ARTIFACTS, 'routinejot-link-phone-confirm.png') })
  const found = await handset.getByTestId('link-found').innerText()
  assert(found.includes(fresh.replace('-', '').slice(-4)), found)
  await handset.getByTestId('link-confirm').click()

  try {
    await handset.getByTestId('link-status').filter({ hasText: 'Linked · syncing' }).waitFor({ timeout: 25000 })
  } catch (error) {
    console.error('PHONE', await handset.locator('body').innerText())
    console.error('DESK', await desk.locator('body').innerText())
    throw error
  }
  await desk.getByTestId('link-status').filter({ hasText: 'Linked · syncing' }).waitFor({ timeout: 25000 })
  await go(desk, 'today', 'Today')
  await desk.getByText('Phone errand', { exact: true }).waitFor({ timeout: 15000 })
  await desk.getByText('Desk errand', { exact: true }).waitFor()
  await go(handset, 'today', 'Today')
  await handset.getByText('Desk errand', { exact: true }).waitFor({ timeout: 15000 })
  await handset.getByText('Phone errand', { exact: true }).waitFor()
  await desk.screenshot({ path: path.join(ARTIFACTS, 'routinejot-link-desktop-synced.png') })
  await handset.screenshot({ path: path.join(ARTIFACTS, 'routinejot-link-phone-synced.png') })

  await desk.reload({ waitUntil: 'domcontentloaded' })
  await desk.getByTestId('app-ready').waitFor()
  await desk.getByText('Phone errand', { exact: true }).waitFor()
  await go(handset, 'today', 'Today')
  await addTask(handset, 'After reload')
  await desk.getByText('After reload', { exact: true }).waitFor({ timeout: 20000 })

  await go(handset, 'more', 'More')
  await handset.getByTestId('link-unlink').click()
  await handset.getByText('Unlinked', { exact: true }).waitFor()
  await go(desk, 'more', 'More')
  await desk.getByText('Unlinked', { exact: true }).waitFor({ timeout: 15000 })
  await go(desk, 'today', 'Today')
  await desk.getByText('After reload', { exact: true }).waitFor()
  await go(handset, 'today', 'Today')
  await handset.getByText('Desk errand', { exact: true }).waitFor()

  await desk.reload({ waitUntil: 'domcontentloaded' })
  await desk.getByTestId('app-ready').waitFor()
  await desk.getByTestId('link-qr-dialog').waitFor({ state: 'detached', timeout: 3000 }).catch(() => {})
  assert((await desk.getByTestId('link-qr-dialog').count()) === 0, 'the QR came back after unlink')
  await desk.getByText('After reload', { exact: true }).waitFor()

  const body = `${await desk.locator('body').innerText()}\n${await handset.locator('body').innerText()}`
  for (const banned of ['Atomic Habits', 'FranklinCovey', 'Franklin Planner', 'Franklin', '7 Habits']) {
    assert(!body.includes(banned), `page contains ${banned}`)
  }
  assert(!errors.length, errors.join('\n'))
  console.log('routinejot link ok', fresh)
} finally {
  await browser.close()
  site.kill()
  relay.close()
}
