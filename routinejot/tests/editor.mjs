// New goal from the routine editor, and the footer clears the bottom nav.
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
  const earlier = page.getByTestId('step-earlier-0')
  const later = page.getByTestId('step-later-0')
  const last = page.getByTestId('step-later-2')
  await earlier.waitFor()
  assert(await earlier.isDisabled(), 'first step can still move earlier')
  assert(!(await later.isDisabled()), 'first step cannot move later')
  assert(await last.isDisabled(), 'last step can still move later')
  assert((await earlier.getAttribute('aria-label')) === 'Move step 1 earlier', await earlier.getAttribute('aria-label'))
  await later.scrollIntoViewIfNeeded()
  await page.screenshot({ path: '/opt/cursor/artifacts/routinejot-step-move-phone.png' })
  await page.getByTestId('routine-name').fill('Morning walk')
  await page.getByTestId('routine-pillar').selectOption({ label: 'Health' })
  await page.getByTestId('routine-goal').selectOption('new')
  await page.getByTestId('new-goal-form').waitFor()
  assert((await page.getByTestId('new-goal-pillar').inputValue()) !== '', 'pillar was not prefilled')
  const pillarLabel = await page.getByTestId('new-goal-pillar').evaluate((element) => element.selectedOptions[0]?.textContent ?? '')
  assert(pillarLabel === 'Health', pillarLabel)
  await page.getByTestId('new-goal-text').fill('Walk most days')
  await page.getByTestId('new-goal-form').scrollIntoViewIfNeeded()
  await page.screenshot({ path: '/opt/cursor/artifacts/routinejot-new-goal-phone.png' })
  await page.getByTestId('new-goal-save').click()
  await page.getByTestId('new-goal-form').waitFor({ state: 'detached' })
  assert((await page.getByTestId('routine-name').inputValue()) === 'Morning walk', 'routine edits were lost')
  const selected = await page.getByTestId('routine-goal').evaluate((element) => element.selectedOptions[0]?.textContent ?? '')
  assert(selected === 'Walk most days', selected)
  await page.getByTestId('tab-plan').click()
  await page.getByText('Walk most days').waitFor()

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  const gap = await page.evaluate(() => {
    const disclaimer = document.querySelector('[data-testid="disclaimer"]')
    const nav = document.querySelector('.tabbar')
    if (!disclaimer || !nav) return -1
    return nav.getBoundingClientRect().top - disclaimer.getBoundingClientRect().bottom
  })
  assert(gap >= 8, `disclaimer sits under the nav (${gap})`)
  await page.screenshot({ path: '/opt/cursor/artifacts/routinejot-nav-clearance-phone.png' })

  await page.getByTestId('tab-today').click()
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  const todayGap = await page.evaluate(() => {
    const disclaimer = document.querySelector('[data-testid="disclaimer"]')
    const nav = document.querySelector('.tabbar')
    return nav.getBoundingClientRect().top - disclaimer.getBoundingClientRect().bottom
  })
  assert(todayGap >= 8, `today disclaimer sits under the nav (${todayGap})`)
  assert(errors.length === 0, errors.join('\n'))
  console.log('editor check ok', { gap, todayGap })
} finally {
  await browser.close()
  server.kill()
}
