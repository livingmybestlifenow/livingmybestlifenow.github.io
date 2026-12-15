// Running step clock, and the tab bar hides while a field is focused.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'

const require = createRequire(import.meta.url)
const { chromium, devices } = require('playwright-core')

const PORT = 8798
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
  await page.getByTestId('tab-routines').click()
  await page.getByRole('button', { name: /Morning/ }).click()
  await page.getByTestId('routine-time').fill('05:00')
  await page.getByLabel('Minutes for step 1').fill('5')
  const first = page.getByTestId('step-clock-0')
  await first.waitFor()
  const firstText = await first.innerText()
  assert(firstText.includes('5:00') && firstText.includes('5:05'), firstText)
  const secondText = await page.getByTestId('step-clock-1').innerText()
  assert(secondText.includes('5:05'), secondText)
  const summary = await page.getByTestId('routine-clock').innerText()
  assert(summary.includes('Done around') && summary.includes('9 min'), summary)
  await first.scrollIntoViewIfNeeded()
  await page.screenshot({ path: '/opt/cursor/artifacts/routinejot-step-times-phone.png' })

  await page.getByTestId('step-later-0').click()
  const moved = await page.getByTestId('step-clock-0').innerText()
  assert(moved.includes('5:00') && moved.includes('5:02'), moved)

  const minutes = page.getByLabel('Minutes for step 1')
  await minutes.focus()
  await page.waitForFunction(() => document.documentElement.classList.contains('keyboard-open'))
  const navHidden = await page.locator('.tabbar').evaluate((element) => getComputedStyle(element).display === 'none')
  assert(navHidden, 'tab bar stayed up while editing')
  await page.screenshot({ path: '/opt/cursor/artifacts/routinejot-keyboard-nav-phone.png' })

  await page.getByTestId('routine-save').click()
  await page.getByTestId('tab-today').click()
  await page.getByText(/5:00/).first().waitFor()
  await page.getByText(/Done around/).waitFor()
  await page.screenshot({ path: '/opt/cursor/artifacts/routinejot-step-times-today-phone.png' })
  assert(errors.length === 0, errors.join('\n'))
  console.log('times check ok')
} finally {
  await browser.close()
  server.kill()
}
