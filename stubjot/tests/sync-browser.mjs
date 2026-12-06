// Two browsers, one local relay: pair, snapshot, edits, tie, photos off, unlink, CSV.
import { spawn } from 'node:child_process'
import sharp from 'sharp'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const repo = path.resolve(root, '..')
const PORT = 8793
const ORIGIN = `http://127.0.0.1:${PORT}`
const relay = { on: false }
const png = '/tmp/stubjot-link-qr.png'
const y4m = '/tmp/stubjot-link-qr.y4m'

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function signalAllowed(data) {
  if (typeof data !== 'string' || data.length < 2 || data.length > 12000) return false
  let message
  try {
    message = JSON.parse(data)
  } catch {
    return false
  }
  if (!message || typeof message !== 'object' || Array.isArray(message)) return false
  const keys = Object.keys(message)
  if (message.t === 'offer' || message.t === 'answer') {
    return keys.length === 2 && keys.includes('t') && typeof message.sdp === 'string' && message.sdp.length > 0 && message.sdp.length < 10000
  }
  if (message.t === 'ice') {
    if (!keys.includes('t') || keys.length > 2) return false
    if (message.candidate == null) return true
    if (typeof message.candidate !== 'object' || Array.isArray(message.candidate)) return false
    return typeof message.candidate.candidate === 'string' && message.candidate.candidate.length < 2000
  }
  return false
}

class Socket {
  constructor(socket) {
    this.socket = socket
    this.buffer = Buffer.alloc(0)
    this.onmessage = () => {}
    this.onclose = () => {}
    socket.on('data', (chunk) => this.#push(chunk))
    socket.on('close', () => this.onclose())
    socket.on('error', () => this.onclose())
  }

  #push(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk])
    while (this.#frame()) {
      /* keep reading */
    }
  }

  #frame() {
    if (this.buffer.length < 2) return false
    const opcode = this.buffer[0] & 0x0f
    const masked = (this.buffer[1] & 0x80) !== 0
    let length = this.buffer[1] & 0x7f
    let offset = 2
    if (length === 126) {
      if (this.buffer.length < 4) return false
      length = this.buffer.readUInt16BE(2)
      offset = 4
    } else if (length === 127) {
      if (this.buffer.length < 10) return false
      length = Number(this.buffer.readBigUInt64BE(2))
      offset = 10
    }
    const maskLen = masked ? 4 : 0
    if (this.buffer.length < offset + maskLen + length) return false
    const mask = masked ? this.buffer.subarray(offset, offset + 4) : null
    offset += maskLen
    const payload = Buffer.from(this.buffer.subarray(offset, offset + length))
    if (mask) {
      for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i & 3]
    }
    this.buffer = this.buffer.subarray(offset + length)
    if (opcode === 0x8) {
      this.close()
      return false
    }
    if (opcode === 0x9) {
      this.#send(payload, 0x0a)
      return true
    }
    if (opcode === 0x1) this.onmessage(payload.toString('utf8'))
    return true
  }

  send(text) {
    this.#send(Buffer.from(text), 0x01)
  }

  #send(payload, opcode) {
    const header = payload.length < 126 ? Buffer.from([0x80 | opcode, payload.length]) : Buffer.alloc(4)
    if (payload.length >= 126) {
      header[0] = 0x80 | opcode
      header[1] = 126
      header.writeUInt16BE(payload.length, 2)
    }
    this.socket.write(Buffer.concat([header, payload]))
  }

  close() {
    try {
      this.#send(Buffer.alloc(0), 0x08)
    } catch {
      /* already gone */
    }
    try {
      this.socket.end()
    } catch {
      /* already gone */
    }
  }
}

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.gz': 'application/octet-stream',
  '.wasm': 'application/wasm',
}

const rooms = new Map()

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url || '/', ORIGIN)
    if (url.pathname === '/stubjot/sync-config.js' && relay.on) {
      response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' })
      response.end(`export const RELAY_URL = ${JSON.stringify(`ws://127.0.0.1:${PORT}`)};\n`)
      return
    }
    let pathname = decodeURIComponent(url.pathname)
    if (pathname === '/stubjot' || pathname === '/stubjot/') pathname = '/stubjot/index.html'
    if (!pathname.startsWith('/stubjot/')) {
      response.writeHead(404)
      response.end('not found')
      return
    }
    const file = path.join(repo, pathname)
    const data = await readFile(file)
    const type = types[path.extname(file)] || 'application/octet-stream'
    response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' })
    response.end(data)
  } catch {
    response.writeHead(404)
    response.end('not found')
  }
})

server.on('upgrade', (request, socket) => {
  const url = new URL(request.url || '/', ORIGIN)
  const match = url.pathname.match(/^\/room\/([a-f0-9]{32})$/)
  if (!match) {
    socket.end('HTTP/1.1 404 Not Found\r\n\r\n')
    return
  }
  const peers = rooms.get(match[1]) || new Set()
  if (peers.size >= 2) {
    socket.end('HTTP/1.1 409 Conflict\r\n\r\n')
    return
  }
  const key = request.headers['sec-websocket-key']
  const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
  const ws = new Socket(socket)
  peers.add(ws)
  rooms.set(match[1], peers)
  ws.onmessage = (text) => {
    if (!signalAllowed(text)) {
      ws.close()
      return
    }
    for (const other of peers) if (other !== ws) other.send(text)
  }
  ws.onclose = () => peers.delete(ws)
})

await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve))

const pngBytes = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

async function dismiss(page) {
  const later = page.getByRole('button', { name: 'Not now' })
  if (await later.count()) await later.click()
}

async function seed(page, dbName, receipt, photo) {
  await page.evaluate(
    async ({ dbName, receipt, photo }) => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(dbName, 1)
        request.onupgradeneeded = () => {
          const database = request.result
          if (!database.objectStoreNames.contains('receipts')) database.createObjectStore('receipts', { keyPath: 'id' })
          if (!database.objectStoreNames.contains('photos')) database.createObjectStore('photos', { keyPath: 'id' })
          if (!database.objectStoreNames.contains('meta')) database.createObjectStore('meta', { keyPath: 'key' })
        }
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      await new Promise((resolve, reject) => {
        const names = ['receipts']
        if (photo) names.push('photos')
        const tx = db.transaction(names, 'readwrite')
        tx.objectStore('receipts').put(receipt)
        if (photo) {
          const bytes = Uint8Array.from(atob(photo.b64), (char) => char.charCodeAt(0))
          tx.objectStore('photos').put({
            id: photo.id,
            blob: new Blob([bytes], { type: 'image/png' }),
            width: 1,
            height: 1,
            createdAt: receipt.createdAt,
          })
        }
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
      })
      db.close()
    },
    { dbName, receipt, photo },
  )
}

async function vendorOf(page, dbName, id) {
  return page.evaluate(
    async ({ dbName, id }) => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(dbName)
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const vendor = await new Promise((resolve, reject) => {
        const tx = db.transaction('receipts', 'readonly')
        const request = tx.objectStore('receipts').get(id)
        request.onsuccess = () => resolve(request.result?.vendor ?? null)
        request.onerror = () => reject(request.error)
      })
      db.close()
      return vendor
    },
    { dbName, id },
  )
}

async function countStore(page, dbName, store) {
  return page.evaluate(
    async ({ dbName, store }) => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(dbName)
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const count = await new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readonly')
        const request = tx.objectStore(store).count()
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      db.close()
      return count
    },
    { dbName, store },
  )
}

async function putVendor(page, dbName, id, vendor, updatedAt) {
  await page.evaluate(
    async ({ dbName, id, vendor, updatedAt }) => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(dbName)
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      await new Promise((resolve, reject) => {
        const tx = db.transaction('receipts', 'readwrite')
        const store = tx.objectStore('receipts')
        const get = store.get(id)
        get.onsuccess = () => {
          const row = get.result
          if (!row) {
            reject(new Error(`missing ${id}`))
            return
          }
          row.vendor = vendor
          row.updatedAt = updatedAt
          store.put(row)
        }
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
      })
      db.close()
    },
    { dbName, id, vendor, updatedAt },
  )
}

const phoneReceipt = {
  id: 'receipt-phone-1',
  createdAt: Date.parse('2026-11-26T15:04:00Z'),
  updatedAt: Date.parse('2026-11-26T15:04:00Z'),
  amountCents: 1840,
  date: '2026-11-26',
  vendor: 'Cafe Phone',
  category: 'meals',
  note: 'shift',
  verified: true,
  photoId: 'photo-phone-1',
  ocrSnippet: '',
  glare: false,
  blur: false,
}

const localReceipt = {
  id: 'local-desk-1',
  createdAt: 1,
  updatedAt: 1,
  amountCents: 100,
  date: '2026-01-01',
  vendor: 'Desktop Local',
  category: 'other',
  note: '',
  verified: true,
  photoId: null,
  ocrSnippet: '',
  glare: false,
  blur: false,
}

const launchArgs = ['--disable-features=WebRtcHideLocalIpsWithMdns', '--no-sandbox', '--disable-dev-shm-usage']
const browser = await chromium.launch({ args: launchArgs })
const desktopBrowser = browser
let phoneBrowser = null

try {
  const config = await readFile(path.join(root, 'sync-config.js'), 'utf8')
  const sourceConfig = await readFile(path.join(root, 'app/public/sync-config.js'), 'utf8')
  assert(config.includes('export const RELAY_URL = ""'), 'built relay url is not empty')
  assert(sourceConfig.includes('export const RELAY_URL = ""'), 'source relay url is not empty')
  const html = await readFile(path.join(root, 'index.html'), 'utf8')
  const policy = html.match(/Content-Security-Policy"\s+content="([^"]+)"/)?.[1] ?? ''
  assert(policy.includes("connect-src 'self'"), 'connect-src changed')
  assert(!policy.includes('stun:') && !policy.includes('workers.dev'), 'csp allows the relay before RELAY_URL is set')

  const hidden = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })
  const hiddenPage = await hidden.newPage()
  await hiddenPage.goto(`${ORIGIN}/stubjot/`, { waitUntil: 'domcontentloaded' })
  await hiddenPage.getByRole('heading', { name: 'Receipts', exact: true }).waitFor()
  await dismiss(hiddenPage)
  await hiddenPage.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: 'More' }).click()
  await hiddenPage.getByRole('heading', { name: 'More' }).waitFor()
  assert((await hiddenPage.getByTestId('link-desktop').count()) === 0, 'link shown while relay is empty')
  assert((await hiddenPage.getByTestId('link-banner').count()) === 0, 'banner shown while relay is empty')
  const hiddenNames = await hiddenPage.evaluate(async () => (await indexedDB.databases()).map((db) => db.name))
  assert(hiddenNames.includes('stubjot'), 'phone database was not opened')
  assert(!hiddenNames.includes('stubjot-desktop-link'), 'desktop copy was created while the link is hidden')
  const libs = await hiddenPage.evaluate(() => typeof qrcode === 'function' && typeof jsQR === 'function')
  assert(libs, 'qr libraries did not load')
  await hidden.close()

  relay.on = true
  const desktopContext = await desktopBrowser.newContext({
    viewport: { width: 1280, height: 800 },
    serviceWorkers: 'block',
  })
  await desktopContext.addInitScript(() => sessionStorage.setItem('stubjot-link-offered', '1'))
  const desktop = await desktopContext.newPage()
  desktop.setDefaultTimeout(20000)
  const desktopErrors = []
  desktop.on('pageerror', (error) => desktopErrors.push(error.message))
  await desktop.goto(`${ORIGIN}/stubjot/`, { waitUntil: 'domcontentloaded' })
  await desktop.getByRole('heading', { name: 'Receipts', exact: true }).waitFor()
  await dismiss(desktop)
  await seed(desktop, 'stubjot', localReceipt, null)
  await desktop.reload()
  await desktop.getByRole('button', { name: /Desktop Local/ }).waitFor()
  await dismiss(desktop)
  await desktop.getByRole('button', { name: 'More', exact: true }).click()
  await desktop.getByTestId('link-desktop').waitFor()
  await desktop.getByRole('button', { name: 'Show QR code' }).click()
  const qr = desktop.getByTestId('link-qr')
  await qr.waitFor()
  const payload = await desktop.evaluate(() => {
    const image = document.querySelector('[data-testid="link-qr"]')
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0)
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
    return window.jsQR(pixels.data, pixels.width, pixels.height)?.data || ''
  })
  assert(payload.startsWith('stubjot:'), `qr payload ${payload}`)
  const qrUrl = await qr.getAttribute('src')
  await sharp(Buffer.from(String(qrUrl).split(',')[1], 'base64'))
    .resize(480, 480, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 1 } })
    .png()
    .toFile(png)
  await new Promise((resolve, reject) => {
    const child = spawn(
      'ffmpeg',
      ['-y', '-loop', '1', '-i', png, '-frames:v', '50', '-r', '10', '-vf', 'scale=480:480:force_original_aspect_ratio=decrease,pad=640:480:(ow-iw)/2:(oh-ih)/2:white', '-pix_fmt', 'yuv420p', y4m],
      { stdio: 'ignore' },
    )
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg ${code}`))))
  })

  phoneBrowser = await chromium.launch({
    args: [...launchArgs, '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${y4m}`],
  })
  const phoneContext = await phoneBrowser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    permissions: ['camera'],
    serviceWorkers: 'block',
  })
  const phone = await phoneContext.newPage()
  phone.setDefaultTimeout(20000)
  const phoneErrors = []
  phone.on('pageerror', (error) => phoneErrors.push(error.message))
  await phone.goto(`${ORIGIN}/stubjot/`, { waitUntil: 'domcontentloaded' })
  await phone.getByRole('heading', { name: 'Receipts', exact: true }).waitFor()
  await dismiss(phone)
  await seed(phone, 'stubjot', phoneReceipt, { id: 'photo-phone-1', b64: pngBytes.toString('base64') })
  await phone.reload()
  await phone.getByRole('button', { name: /Cafe Phone/ }).waitFor()
  await dismiss(phone)
  await phone.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: 'More' }).click()
  const photos = phone.getByTestId('include-photos')
  await photos.waitFor()
  assert((await photos.isChecked()) === false, 'photos were included by default')
  await phone.getByRole('button', { name: 'Scan QR code' }).click()
  await phone.getByTestId('link-scan').waitFor()

  await desktop.getByText('Photos stayed on the phone.').waitFor({ timeout: 30000 })
  await desktop.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: 'Receipts' }).click()
  await desktop.getByRole('button', { name: /Cafe Phone/ }).waitFor()
  assert((await desktop.getByRole('button', { name: /Desktop Local/ }).count()) === 0, 'desktop local receipt leaked into the link')
  assert((await countStore(phone, 'stubjot', 'photos')) === 1, 'phone photo was removed')
  assert((await countStore(desktop, 'stubjot-desktop-link', 'photos')) === 0, 'photo was copied while photos are off')
  assert((await vendorOf(desktop, 'stubjot', 'local-desk-1')) === 'Desktop Local', 'desktop local receipt was wiped by the link')

  await phone.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: 'Receipts' }).click()
  await phone.getByRole('button', { name: /Cafe Phone/ }).click()
  await phone.getByRole('button', { name: 'Edit' }).click()
  await phone.getByLabel('Vendor').fill('Cafe Phone Edited')
  await phone.getByRole('button', { name: 'Save receipt' }).click()
  await desktop.getByRole('button', { name: /Cafe Phone Edited/ }).waitFor({ timeout: 15000 })

  await desktop.getByRole('button', { name: /Cafe Phone Edited/ }).click()
  await desktop.getByRole('button', { name: 'Edit' }).click()
  await desktop.getByLabel('Vendor').fill('Cafe Desk Edited')
  await desktop.getByRole('button', { name: 'Save receipt' }).click()
  await phone.getByRole('main').getByRole('button', { name: 'Receipts' }).click()
  await phone.getByRole('button', { name: /Cafe Desk Edited/ }).waitFor({ timeout: 15000 })
  await desktop.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: 'Receipts' }).click()
  await desktop.getByRole('button', { name: /Cafe Desk Edited/ }).waitFor()

  const tieAt = 8_000_000_000_000
  await putVendor(phone, 'stubjot', 'receipt-phone-1', 'Tie Phone', tieAt)
  await putVendor(desktop, 'stubjot-desktop-link', 'receipt-phone-1', 'Tie Desk', tieAt)
  await desktop.getByRole('button', { name: /Tie Phone/ }).waitFor({ timeout: 15000 })
  assert((await vendorOf(phone, 'stubjot', 'receipt-phone-1')) === 'Tie Phone', 'phone lost the tie')
  assert((await vendorOf(desktop, 'stubjot-desktop-link', 'receipt-phone-1')) === 'Tie Phone', 'desktop kept its tie')

  await desktop.getByRole('button', { name: 'More', exact: true }).click()
  const downloadPromise = desktop.waitForEvent('download')
  await desktop.getByRole('button', { name: 'Download CSV' }).click()
  const download = await downloadPromise
  assert(download.suggestedFilename().startsWith('stubjot-'), download.suggestedFilename())
  assert(download.suggestedFilename().endsWith('.csv'), 'csv extension')
  const csvPath = path.join('/tmp', download.suggestedFilename())
  await download.saveAs(csvPath)
  const csv = await readFile(csvPath, 'utf8')
  assert(csv.includes('Tie Phone'), 'csv missing the phone receipt')
  assert(csv.includes('18.40'), 'csv missing the amount')
  assert(!csv.includes('Desktop Local'), 'csv included the computer’s own receipt')

  await desktop.getByTestId('unlink').click()
  await desktop.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: 'Receipts' }).click()
  await desktop.getByRole('button', { name: /Desktop Local/ }).waitFor({ timeout: 15000 })
  assert((await desktop.getByRole('button', { name: /Tie Phone/ }).count()) === 0, 'unlinked copy stayed on screen')
  const names = await desktop.evaluate(async () => (await indexedDB.databases()).map((db) => db.name))
  assert(!names.includes('stubjot-desktop-link'), `desktop copy remained: ${names.join(',')}`)
  assert((await vendorOf(phone, 'stubjot', 'receipt-phone-1')) === 'Tie Phone', 'unlink changed the phone')
  assert((await countStore(phone, 'stubjot', 'photos')) === 1, 'unlink removed the phone photo')
  assert((await vendorOf(desktop, 'stubjot', 'local-desk-1')) === 'Desktop Local', 'unlink wiped the computer’s own receipts')
  assert(desktopErrors.length === 0, desktopErrors.join('\n'))
  assert(phoneErrors.length === 0, phoneErrors.join('\n'))
  console.log('SYNC_BROWSER_OK')
} catch (error) {
  await mkdir('/opt/cursor/artifacts/stubjot', { recursive: true }).catch(() => undefined)
  console.error(error)
  process.exitCode = 1
} finally {
  await browser.close()
  if (phoneBrowser) await phoneBrowser.close()
  server.close()
}
