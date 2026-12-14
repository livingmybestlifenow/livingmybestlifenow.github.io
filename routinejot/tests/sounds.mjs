// The sound picker is on More, Free sounds save as a short WAV, and a Pro sound stays locked.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'

const require = createRequire(import.meta.url)
const { chromium, devices } = require('playwright-core')

const PORT = 8787
const ORIGIN = `http://127.0.0.1:${PORT}`

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], {
  cwd: '/agent/repos/livingmybestlifenow.github.io',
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
  const context = await browser.newContext({ ...devices['Pixel 7'], locale: 'en-US', acceptDownloads: true })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${ORIGIN}/routinejot/`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('onboard-next').click()
  await page.getByTestId('onboard-skip').click()
  await page.getByTestId('template-morning').click()
  await page.getByTestId('tab-more').click()
  await page.getByTestId('sound-settings').scrollIntoViewIfNeeded()
  await page.getByTestId('sound-lumen').waitFor()
  await page.getByTestId('sound-spark').waitFor()
  await page.screenshot({ path: '/opt/cursor/artifacts/routinejot-sounds-phone.png' })
  const downloadPromise = page.waitForEvent('download')
  await page.getByTestId('sound-save-lumen').click()
  const download = await downloadPromise
  const path = '/tmp/routinejot-lumen.wav'
  await download.saveAs(path)
  const wav = await readFile(path)
  assert(wav.subarray(0, 4).toString() === 'RIFF', 'wav missing RIFF')
  assert(wav.byteLength > 44 && wav.byteLength < 500_000, String(wav.byteLength))
  await page.getByTestId('sound-vessel').getByRole('button', { name: 'Preview' }).click()
  await page.getByText('That sound is part of Pro.').waitFor()
  await page.getByTestId('sound-off').click()
  await page.getByRole('switch', { name: 'Off' }).waitFor()
  assert(errors.length === 0, errors.join('\n'))
  console.log('sounds check ok')
} finally {
  await browser.close()
  server.kill()
}
