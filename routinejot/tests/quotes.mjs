// Daily quote card: a gas day, a brakes day, and the Bible setting.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'

const require = createRequire(import.meta.url)
const { chromium, devices } = require('playwright-core')

const PORT = 8791
const ORIGIN = `http://127.0.0.1:${PORT}`

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], {
  cwd: new URL('../..', import.meta.url),
  stdio: 'ignore',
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
  throw new Error('server did not start')
}

const browser = await chromium.launch({
  executablePath: '/usr/local/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})

try {
  await waitUp()
  await mkdir('/opt/cursor/artifacts', { recursive: true })
  const context = await browser.newContext({ ...devices['Pixel 7'], locale: 'en-US' })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${ORIGIN}/routinejot/`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('onboard-next').click()
  await page.getByTestId('onboard-skip').click()
  await page.getByTestId('template-morning').click()
  const card = page.getByTestId('daily-quote')
  await card.waitFor()
  const firstDay = Number(await card.getAttribute('data-day'))
  const firstMode = await card.getAttribute('data-mode')
  assert(firstMode === (firstDay % 2 === 1 ? 'gas' : 'brakes'), `${firstDay} ${firstMode}`)
  await card.scrollIntoViewIfNeeded()
  await page.screenshot({ path: `/opt/cursor/artifacts/routinejot-quote-${firstMode}-phone.png` })
  await page.getByTestId('day-next').click()
  await page.waitForFunction((day) => document.querySelector('[data-testid="daily-quote"]')?.getAttribute('data-day') !== String(day), firstDay)
  const secondMode = await card.getAttribute('data-mode')
  assert(secondMode !== firstMode, secondMode)
  await card.scrollIntoViewIfNeeded()
  await page.screenshot({ path: `/opt/cursor/artifacts/routinejot-quote-${secondMode}-phone.png` })
  await page.getByRole('link', { name: 'Source' }).waitFor()
  await page.getByTestId('tab-more').click()
  await page.getByTestId('bible-setting').scrollIntoViewIfNeeded()
  await page.getByTestId('bible-toggle').waitFor()
  assert((await page.getByTestId('bible-toggle').getAttribute('aria-checked')) === 'true', 'verses start off')
  await page.screenshot({ path: '/opt/cursor/artifacts/routinejot-bible-setting-phone.png' })
  assert(errors.length === 0, errors.join('\n'))
  console.log('quotes check ok', { firstDay, firstMode, secondMode })
} finally {
  await browser.close()
  server.kill()
}
