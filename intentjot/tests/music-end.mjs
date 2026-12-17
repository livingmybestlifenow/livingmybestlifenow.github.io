// Checks the music-ending control and that "let the song finish" lengthens the pass.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'

const require = createRequire(import.meta.url)
const { chromium, devices } = require('playwright-core')
const PORT = 8802
const ORIGIN = `http://127.0.0.1:${PORT}`
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], {
  cwd: new URL('../../', import.meta.url).pathname,
  stdio: 'ignore',
})

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

for (let i = 0; i < 40; i += 1) {
  try {
    if ((await fetch(`${ORIGIN}/intentjot/`)).ok) break
  } catch {
    /* not up yet */
  }
  await new Promise((resolve) => setTimeout(resolve, 150))
}

const browser = await chromium.launch({
  executablePath: '/usr/local/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'],
})
try {
  const page = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${ORIGIN}/intentjot/`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('app-ready').waitFor()
  await page.getByTestId('tab-words').click()
  await page.getByTestId('add-statement-Mind').click()
  await page.getByTestId('statement-text').fill('It is my intention to sit quietly')
  await page.getByTestId('voice-builtin').check()
  await page.getByTestId('save-statement').click()
  await page.getByTestId('tab-listen').click()
  await page.getByTestId('pause-off').click()
  await page.getByTestId('music-hearth').click()
  await page.getByTestId('music-end-finish').click()
  await page.getByText('until this loop ends').waitFor()
  await page.getByTestId('render-session').click()
  await page.waitForFunction(() => {
    const element = document.querySelector('[data-testid="session-audio"]')
    return element instanceof HTMLAudioElement && element.loop === false && element.duration > 6
  }, null, { timeout: 20000 })
  const duration = await page.getByTestId('session-audio').evaluate((element) => element.duration)
  const label = await page.getByTestId('session-length').innerText()
  assert(label.startsWith('This pass is'), label)
  assert(duration < 20 * 60, `duration ${duration}`)
  assert(!errors.length, errors.join('\n'))
  console.log('music ending ok', { duration, label })
} finally {
  await browser.close()
  server.kill()
}
