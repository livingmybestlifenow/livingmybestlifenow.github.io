// Free notes stop at 500 characters. A note that is already longer stays whole.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'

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
  const context = await browser.newContext({ ...devices['Pixel 7'], locale: 'en-US' })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${ORIGIN}/routinejot/`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('onboard-next').click()
  await page.getByTestId('onboard-skip').click()
  await page.getByTestId('template-morning').click()
  const notes = page.getByTestId('daily-notes')
  await notes.fill('hi')
  assert((await page.getByTestId('note-limit').count()) === 0, 'counter showed far from the limit')
  await notes.fill('x'.repeat(460))
  await page.getByTestId('note-limit').waitFor()
  await notes.fill('x'.repeat(600))
  assert((await notes.inputValue()).length === 500, 'free note grew past 500')
  await page.getByTestId('tab-more').click()
  await page.getByTestId('pro-toggle').click()
  await page.getByTestId('tab-today').click()
  const long = 'y'.repeat(640)
  await notes.fill(long)
  await notes.blur()
  await page.waitForTimeout(400)
  assert((await notes.inputValue()) === long, 'pro note was capped')
  await page.getByTestId('tab-more').click()
  await page.getByTestId('pro-toggle').click()
  await page.getByTestId('tab-today').click()
  assert((await notes.inputValue()) === long, 'turning Pro off truncated the note')
  await page.getByText('Already past 500').waitFor()
  await notes.fill(long.slice(0, 510))
  assert((await notes.inputValue()).length === 510, 'a long note could not be shortened')
  await notes.fill(`${long}z`)
  assert((await notes.inputValue()) === long, 'free mode extended a note that was already over the cap')
  assert(errors.length === 0, errors.join('\n'))
  console.log('notes check ok')
} finally {
  await browser.close()
  server.kill()
}
