// Phone screens for the bundled learning page.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'

const require = createRequire(import.meta.url)
const { chromium, devices } = require('playwright-core')

const PORT = 8793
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
  const context = await browser.newContext({
    ...devices['Pixel 7'],
    locale: 'en-US',
    serviceWorkers: 'allow',
  })
  await context.setOffline(true)
  await context.setOffline(false)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const hosts = new Set()
  page.on('request', (request) => {
    try {
      hosts.add(new URL(request.url()).hostname)
    } catch {
      /* ignore */
    }
  })
  await page.goto(`${ORIGIN}/routinejot/`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('onboard-next').click()
  await page.getByTestId('onboard-skip').click()
  await page.getByTestId('template-morning').click()
  await page.getByTestId('learn-tip').waitFor()
  await page.getByTestId('learn-disclaimer').waitFor()
  await page.getByRole('link', { name: '988' }).waitFor()
  await page.screenshot({ path: '/opt/cursor/artifacts/routinejot-learn-today.png' })
  await page.getByTestId('learn-dismiss').click()
  await page.getByTestId('learn-tip').waitFor({ state: 'detached' })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByTestId('app-ready').waitFor()
  assert((await page.getByTestId('learn-tip').count()) === 0, 'the tip came back')

  await page.getByTestId('tab-more').click()
  await page.getByTestId('learn-card').waitFor()
  await page.getByTestId('learn-card').scrollIntoViewIfNeeded()
  await page.getByTestId('learn-card').getByTestId('learn-disclaimer').waitFor()
  await page.screenshot({ path: '/opt/cursor/artifacts/routinejot-learn-more.png' })
  await page.getByRole('button', { name: 'Gas and brakes: dopamine and serotonin' }).click()
  await page.getByRole('heading', { name: 'Dopamine and Serotonin: The Gas and the Brakes' }).waitFor()
  await page.getByText('If the weekly review is part of your plan').waitFor()
  assert((await page.getByText('in the weekly review can help too').count()) === 0, 'free users are promised the weekly review')
  const source = page.getByRole('link', { name: 'Opponent interactions between serotonin and dopamine.' })
  assert((await source.getAttribute('target')) === '_blank', 'source does not open in a new tab')
  assert((await source.getAttribute('href'))?.startsWith('https://doi.org/'), 'source href missing')
  await page.getByTestId('learn-page').getByTestId('learn-disclaimer').waitFor()
  await page.screenshot({ path: '/opt/cursor/artifacts/routinejot-learn-page.png', fullPage: true })

  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByTestId('app-ready').waitFor({ timeout: 15000 })
  await page.getByTestId('tab-more').click()
  await page.getByRole('button', { name: 'Gas and brakes: dopamine and serotonin' }).click()
  await page.getByRole('heading', { name: 'Keeping the gas healthy' }).waitFor()
  const outside = [...hosts].filter((host) => host && host !== '127.0.0.1' && host !== 'localhost')
  assert(outside.length === 0, `learning page fetched ${outside.join(',')}`)
  assert(errors.length === 0, errors.join('\n'))
  console.log('learn check ok')
} finally {
  await browser.close()
  server.kill()
}
