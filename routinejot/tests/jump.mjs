// Jump to a date from the day header, including a short month and a bad typed date.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'

const require = createRequire(import.meta.url)
const { chromium, devices } = require('playwright-core')

const PORT = 8789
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
  await page.getByTestId('jump-date').click()
  await page.getByTestId('jump-panel').waitFor()
  await page.getByTestId('jump-typed').fill('2026-01-31')
  await page.getByTestId('jump-go').click()
  await page.getByTestId('jump-panel').waitFor({ state: 'detached' })
  assert((await page.getByTestId('today-date').getAttribute('data-date')) === '2026-01-31', 'did not land on Jan 31')
  await page.getByTestId('jump-date').click()
  await page.getByTestId('jump-month-later').click()
  await page.getByText('February 28, 2026').waitFor()
  await page.screenshot({ path: '/opt/cursor/artifacts/routinejot-jump-date-phone.png' })
  await page.getByTestId('jump-go').click()
  assert((await page.getByTestId('today-date').getAttribute('data-date')) === '2026-02-28', 'January 31 did not clamp to February 28')
  await page.getByTestId('jump-date').click()
  await page.getByTestId('jump-typed').fill('soon')
  await page.getByTestId('jump-go').click()
  await page.getByTestId('jump-error').waitFor()
  await page.getByTestId('jump-native').focus()
  await page.waitForFunction(() => document.documentElement.classList.contains('keyboard-open'))
  const hiddenWhileDate = await page.locator('.tabbar').evaluate((element) => getComputedStyle(element).display === 'none')
  assert(hiddenWhileDate, 'tab bar stayed visible while the date field was focused')
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark'
  })
  const nightPaper = await page.getByTestId('jump-panel').evaluate((element) => getComputedStyle(element).backgroundColor)
  assert(nightPaper !== 'rgb(255, 250, 243)', 'night theme left the panel on the day paper color')
  await page.screenshot({ path: '/opt/cursor/artifacts/routinejot-jump-date-night.png' })
  await page.keyboard.press('Escape')
  await page.getByTestId('jump-panel').waitFor({ state: 'detached' })
  assert((await page.getByTestId('today-date').getAttribute('data-date')) === '2026-02-28', 'invalid date changed the day')
  const desktop = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' })
  const wide = await desktop.newPage()
  await wide.goto(`${ORIGIN}/routinejot/`, { waitUntil: 'domcontentloaded' })
  await wide.getByTestId('onboard-next').click()
  await wide.getByTestId('onboard-skip').click()
  await wide.getByTestId('template-morning').click()
  await wide.getByTestId('link-close').click()
  await wide.getByTestId('jump-date').click()
  await wide.getByTestId('jump-panel').waitFor()
  await wide.screenshot({ path: '/opt/cursor/artifacts/routinejot-jump-date-desktop.png' })
  await wide.getByTestId('jump-backdrop').click({ position: { x: 12, y: 12 } })
  await wide.getByTestId('jump-panel').waitFor({ state: 'detached' })
  await desktop.close()
  await page.getByTestId('tab-routines').click()
  await page.getByRole('button', { name: /Morning/ }).click()
  await page.getByLabel('Minutes for step 1').focus()
  await page.waitForFunction(() => document.documentElement.classList.contains('keyboard-open'))
  const hidden = await page.locator('.tabbar').evaluate((element) => getComputedStyle(element).display === 'none')
  assert(hidden, 'tab bar stayed visible while a field was focused')
  assert(errors.length === 0, errors.join('\n'))
  console.log('jump check ok')
} finally {
  await browser.close()
  server.kill()
}
