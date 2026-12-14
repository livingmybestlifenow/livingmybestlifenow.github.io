// Phone check: the stacking sentence is editable text, and a saved cue stays put.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'

const require = createRequire(import.meta.url)
const { chromium, devices } = require('playwright-core')

const PORT = 8792
const ORIGIN = `http://127.0.0.1:${PORT}`
const TEMPLATE = 'After I [current habit], I will [this] at [time] in [place]'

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
  const first = page.getByTestId('step-cue-1')
  await first.waitFor()
  assert((await first.inputValue()) === TEMPLATE, await first.inputValue())
  await page.getByPlaceholder('Step name').first().waitFor()
  const kept = page.getByTestId('step-cue-2')
  const keptValue = await kept.inputValue()
  assert(keptValue.startsWith('After I make the bed'), keptValue)
  assert(!keptValue.includes('[current habit]'), 'a saved cue was replaced with the template')
  await first.scrollIntoViewIfNeeded()
  await page.getByTestId('cue-blank-current habit').first().click()
  const selected = await first.evaluate((element) => element.value.slice(element.selectionStart, element.selectionEnd))
  assert(selected === '[current habit]', selected)
  await page.screenshot({ path: '/opt/cursor/artifacts/routinejot-cue-phone.png' })
  await page.getByTestId('routine-save').click()
  await page.getByRole('heading', { name: 'Routines' }).waitFor()
  await page.getByTestId('tab-today').click()
  await page.getByText('After I make the bed, I will sit for a quiet minute').waitFor()
  assert((await page.getByText(TEMPLATE).count()) === 0, 'untouched template was shown as a saved cue')
  await page.getByTestId('tab-routines').click()
  await page.getByRole('button', { name: /Morning/ }).click()
  assert((await page.getByTestId('step-cue-1').inputValue()) === TEMPLATE, 'empty cue did not offer the sentence again')
  assert((await page.getByTestId('step-cue-2').inputValue()) === keptValue, 'saved cue changed')
  await page.getByTestId('add-step').click()
  await page.getByLabel('Step 4 name').fill('Read')
  await page.getByTestId('step-cue-4').scrollIntoViewIfNeeded()
  await page.getByTestId('cue-blank-current habit').last().click()
  const picks = page.getByTestId('cue-picks-4')
  await picks.waitFor()
  const suggestion = page.getByTestId('cue-pick-suggestion')
  assert((await suggestion.innerText()).includes('first task'), await suggestion.innerText())
  await page.getByRole('button', { name: 'Make the bed' }).waitFor()
  await picks.scrollIntoViewIfNeeded()
  await page.screenshot({ path: '/opt/cursor/artifacts/routinejot-cue-picks-phone.png' })
  await suggestion.click()
  const filled = await page.getByTestId('step-cue-4').inputValue()
  assert(filled.startsWith('After I name the day'), filled)
  assert(filled.includes('I will [this]'), filled)
  await page.getByTestId('routine-save').click()
  await page.getByRole('heading', { name: 'Routines' }).waitFor()
  await page.getByRole('button', { name: /Morning/ }).click()
  await page.getByLabel('Step 3 name').fill('Plan tomorrow')
  await page.getByTestId('routine-save').click()
  await page.getByRole('heading', { name: 'Routines' }).waitFor()
  await page.getByRole('button', { name: /Morning/ }).click()
  const stayed = await page.getByTestId('step-cue-4').inputValue()
  assert(stayed.startsWith('After I name the day'), stayed)
  assert(!stayed.includes('Plan tomorrow'), stayed)
  assert(errors.length === 0, errors.join('\n'))
  console.log('cue check ok')
} finally {
  await browser.close()
  server.kill()
}
