// Letter-size PDFs for a short day and a very long day.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'

const require = createRequire(import.meta.url)
const { chromium, devices } = require('playwright-core')

const PORT = 8786
const ORIGIN = `http://127.0.0.1:${PORT}`
const OUT = '/opt/cursor/artifacts'

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function pdfPages(buffer) {
  const text = buffer.toString('latin1')
  return (text.match(/\/Type\s*\/Page(?!s)/g) ?? []).length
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
  await mkdir(OUT, { recursive: true })
  const context = await browser.newContext({ ...devices['Pixel 7'], locale: 'en-US' })
  const page = await context.newPage()
  await page.addInitScript(() => {
    window.print = () => {}
  })
  await page.goto(`${ORIGIN}/routinejot/`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('onboard-next').click()
  await page.getByTestId('onboard-skip').click()
  await page.getByTestId('template-morning').click()
  await page.getByTestId('task-title').fill('Call the shop')
  await page.getByTestId('task-add').click()
  await page.getByText('Call the shop', { exact: true }).waitFor()
  await page.getByTestId('daily-notes').fill('Market on the way home.')
  await page.getByTestId('print-day').click()
  await page.waitForFunction(() => document.querySelector('[data-print-kind="day"]'))
  const shortPath = `${OUT}/routinejot-print-short.pdf`
  await page.pdf({ path: shortPath, format: 'Letter', printBackground: true, preferCSSPageSize: true })
  const shortPdf = await readFile(shortPath)
  assert(shortPdf.subarray(0, 5).toString() === '%PDF-', 'short pdf missing header')
  assert(pdfPages(shortPdf) === 1, `short day pages ${pdfPages(shortPdf)}`)
  assert(shortPdf.includes(Buffer.from('612 792')) || shortPdf.toString('latin1').includes('612'), 'not letter size')

  await page.getByTestId('daily-notes').fill(`${'A long planning note. '.repeat(400)}\n`)
  await page.getByTestId('daily-notes').blur()
  await page.waitForTimeout(400)
  await page.getByTestId('print-day').click()
  const longPath = `${OUT}/routinejot-print-long.pdf`
  await page.pdf({ path: longPath, format: 'Letter', printBackground: true, preferCSSPageSize: true })
  const longPdf = await readFile(longPath)
  assert(pdfPages(longPdf) > 1, `long day pages ${pdfPages(longPdf)}`)

  await page.getByTestId('print-range').click()
  await page.getByText('Printing a range of days is part of Pro.').waitFor()

  await page.getByTestId('tab-more').click()
  await page.getByTestId('pro-toggle').click()
  await page.getByTestId('tab-today').click()
  await page.getByTestId('daily-notes').fill('Market on the way home.')
  await page.getByTestId('daily-notes').blur()
  await page.waitForTimeout(400)
  const from = await page.getByTestId('print-from').inputValue()
  const [year, month, day] = from.split('-').map(Number)
  const next = new Date(year, month - 1, day + 1)
  const to = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`
  await page.getByTestId('print-to').fill(to)
  await page.getByTestId('print-range').click()
  await page.waitForFunction(() => document.querySelector('[data-print-kind="range"]'))
  const rangePath = `${OUT}/routinejot-print-range.pdf`
  await page.pdf({ path: rangePath, format: 'Letter', printBackground: true, preferCSSPageSize: true })
  const rangePdf = await readFile(rangePath)
  assert(pdfPages(rangePdf) === 2, `range pages ${pdfPages(rangePdf)}`)

  try {
    execFileSync('pdftoppm', ['-png', '-f', '1', '-l', '1', shortPath, `${OUT}/routinejot-print-short`], { stdio: 'ignore' })
    execFileSync('pdftoppm', ['-png', '-f', '1', '-l', '2', longPath, `${OUT}/routinejot-print-long`], { stdio: 'ignore' })
  } catch {
    /* screenshots are optional if pdftoppm is missing */
  }
  console.log('print check ok', { short: pdfPages(shortPdf), long: pdfPages(longPdf), range: pdfPages(rangePdf) })
} finally {
  await browser.close()
  server.kill()
}
