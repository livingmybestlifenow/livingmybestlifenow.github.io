// Production build, Android-sized viewport, standalone launch, reload, offline.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium, devices } = require('playwright-core')

const PORT = 8795
const ORIGIN = `http://127.0.0.1:${PORT}`
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], {
  cwd: REPO,
  stdio: 'ignore',
})

async function waitForServer() {
  for (let i = 0; i < 40; i += 1) {
    try {
      if ((await fetch(`${ORIGIN}/routinejot/`)).ok) return
    } catch {
      /* starting */
    }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  throw new Error('Static server did not start')
}

const pixel = devices['Pixel 7']
const browser = await chromium.launch({
  executablePath: '/usr/local/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})

try {
  await waitForServer()
  const update = await readFile(path.join(REPO, 'routinejot/sw-update.js'), 'utf8')
  assert(!/clients\.navigate\s*\(/.test(update), 'service worker still navigates during activate')
  assert(update.includes('clients.claim'), 'service worker no longer claims clients')
  const sw = await (await fetch(`${ORIGIN}/routinejot/sw.js`)).text()
  assert(sw.includes('sw-update.js'), 'built worker does not import sw-update.js')
  assert(!/clients\.navigate\s*\(/.test(sw), 'built worker navigates clients')

  const context = await browser.newContext({
    ...pixel,
    serviceWorkers: 'allow',
    locale: 'en-US',
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${ORIGIN}/routinejot/`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('app-ready').waitFor({ timeout: 15000 })
  await page.getByRole('heading', { name: 'Life pillars' }).waitFor()
  assert((await page.locator('#root').innerText()).includes('Life pillars'), 'root stayed on the opening line')

  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByTestId('app-ready').waitFor()
  assert(await page.evaluate(() => navigator.serviceWorker.controller != null), 'service worker is not controlling the reloaded page')
  await page.screenshot({ path: '/opt/cursor/artifacts/routinejot-splash-online.png' })

  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByTestId('app-ready').waitFor({ timeout: 15000 })
  await page.getByRole('heading', { name: 'Life pillars' }).waitFor()
  await page.screenshot({ path: '/opt/cursor/artifacts/routinejot-splash-offline.png' })
  await context.setOffline(false)
  assert(errors.length === 0, errors.join('\n'))
  await context.close()

  await rm('/tmp/routinejot-standalone', { recursive: true, force: true })
  const chrome = spawn(
    '/usr/local/bin/google-chrome',
    [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--remote-debugging-port=9227',
      '--user-data-dir=/tmp/routinejot-standalone',
      `--app=${ORIGIN}/routinejot/`,
    ],
    { stdio: 'ignore' },
  )
  try {
    let attached = null
    for (let i = 0; i < 40; i += 1) {
      try {
        attached = await chromium.connectOverCDP('http://127.0.0.1:9227')
        const found = attached.contexts().flatMap((item) => item.pages()).find((item) => item.url().includes('/routinejot'))
        if (found) break
      } catch {
        attached = null
      }
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    if (!attached) throw new Error('Standalone Chrome did not open')
    const app = attached.contexts().flatMap((item) => item.pages()).find((item) => item.url().includes('/routinejot'))
    if (!app) throw new Error('Standalone window has no RoutineJot page')
    const appErrors = []
    app.on('pageerror', (error) => appErrors.push(error.message))
    await app.getByTestId('app-ready').waitFor({ timeout: 15000 })
    await app.getByRole('heading', { name: 'Life pillars' }).waitFor()
    const mode = await app.evaluate(() => window.matchMedia('(display-mode: standalone)').matches)
    assert(mode, 'app window is not standalone')
    await app.setViewportSize(pixel.viewport)
    await app.evaluate(() => navigator.serviceWorker.ready)
    await app.reload({ waitUntil: 'domcontentloaded' })
    await app.getByTestId('app-ready').waitFor()
    assert(await app.evaluate(() => navigator.serviceWorker.controller != null), 'standalone window has no service worker')
    const offline = attached.contexts()[0]
    await offline.setOffline(true)
    await app.reload({ waitUntil: 'domcontentloaded' })
    await app.getByTestId('app-ready').waitFor({ timeout: 15000 })
    await app.getByRole('heading', { name: 'Life pillars' }).waitFor()
    await app.screenshot({ path: '/opt/cursor/artifacts/routinejot-splash-standalone.png' })
    assert(appErrors.length === 0, appErrors.join('\n'))
    console.log('splash check ok', { standalone: mode })
    await attached.close()
  } finally {
    chrome.kill()
  }
} finally {
  await browser.close()
  server.kill()
}
