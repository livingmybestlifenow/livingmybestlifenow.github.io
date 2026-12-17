// Gas and brakes page. Free and Pro, phone and desktop.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium, devices } = require('playwright-core')

const PORT = 8813
const ORIGIN = `http://127.0.0.1:${PORT}`
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const ARTIFACTS = '/opt/cursor/artifacts'
const SOURCES = [
  'https://doi.org/10.1016/S0893-6080(02)00052-7',
  'https://pmc.ncbi.nlm.nih.gov/articles/PMC3055512/',
  'https://www.hubermanlab.com/episode/controlling-your-dopamine-for-motivation-focus-and-satisfaction',
  'https://www.hubermanlab.com/episode/optimize-and-control-your-brain-chemistry-to-improve-health-and-performance',
  'https://www.hubermanlab.com/episode/master-your-sleep-and-be-more-alert-when-awake',
  'https://www.addiction-ssa.org/features/book-excerpt/dopamine-and-the-pleasure-pain-balance/',
  'https://pmc.ncbi.nlm.nih.gov/articles/PMC2077351/',
  'https://pmc.ncbi.nlm.nih.gov/articles/PMC3433285/',
]

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], {
  cwd: REPO,
  stdio: ['ignore', 'pipe', 'pipe'],
})

async function waitForServer() {
  for (let i = 0; i < 40; i += 1) {
    try {
      if ((await fetch(`${ORIGIN}/routinejot/`)).ok) return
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

async function expectPage(page) {
  await page.getByRole('heading', { name: 'Dopamine and Serotonin: The Gas and the Brakes' }).waitFor()
  await page.getByText('dopamine is the gas pedal and serotonin is the brakes').waitFor()
  await page.getByText('Find the reward in the effort.').waitFor()
  await page.getByText('When you have the weekly review').waitFor()
  const note = await page.getByTestId('learn-note').innerText()
  assert(note.includes('call or text 988'), note)
  assert(note.includes('not medical advice'), note)
  const hrefs = await page.getByTestId('learn-source').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')))
  assert(hrefs.join('|') === SOURCES.join('|'), hrefs.join('\n'))
  const wide = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)
  assert(wide, 'learn page is wider than the viewport')
}

const browser = await chromium.launch({
  executablePath: '/usr/local/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})

try {
  await waitForServer()
  await mkdir(ARTIFACTS, { recursive: true })
  const hosts = new Set()
  const context = await browser.newContext({ ...devices['Pixel 7'], locale: 'en-US', serviceWorkers: 'allow' })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    try { hosts.add(new URL(request.url()).hostname) } catch { /* ignore */ }
  })
  await onboard(page)
  await page.getByTestId('today-learn').click()
  await expectPage(page)
  await page.screenshot({ path: path.join(ARTIFACTS, 'routinejot-learn-phone.png'), fullPage: true })
  await page.getByTestId('screen-back').click()
  await page.getByTestId('today-date').waitFor()
  await page.getByTestId('tab-more').click()
  await page.getByTestId('open-learn').click()
  await expectPage(page)
  await page.getByTestId('screen-back').click()
  await page.getByTestId('pro-toggle').click()
  await page.getByText('On for this test').waitFor()
  await page.getByTestId('open-learn').click()
  await expectPage(page)
  const body = await page.locator('body').innerText()
  for (const banned of ['Atomic Habits', 'FranklinCovey', 'Franklin Planner', 'Franklin', '7 Habits']) {
    assert(!body.includes(banned), `page contains ${banned}`)
  }

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('navigation', { name: 'Primary' }).waitFor()
  const box = await page.getByTestId('learn-screen').boundingBox()
  assert(box && box.width <= 640, `learn column is too wide: ${box?.width}`)
  await page.screenshot({ path: path.join(ARTIFACTS, 'routinejot-learn-desktop.png') })
  await page.setViewportSize({ width: 360, height: 800 })
  await expectPage(page)
  await page.screenshot({ path: path.join(ARTIFACTS, 'routinejot-learn-360.png'), fullPage: false })

  assert(!errors.length, errors.join('\n'))
  const outside = [...hosts].filter((host) => host && host !== '127.0.0.1' && host !== 'localhost')
  assert(outside.length === 0, `unexpected hosts ${outside.join(',')}`)
  console.log('routinejot learn ok')
} finally {
  await browser.close()
  server.kill()
}
