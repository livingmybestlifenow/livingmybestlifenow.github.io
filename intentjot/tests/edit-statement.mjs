// Words cards on a 360px-wide phone: full text, Edit, and no saved blank opening.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright-core')
const PORT = 8804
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
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})
try {
  const page = await (await browser.newContext({ viewport: { width: 360, height: 800 }, locale: 'en-US' })).newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${ORIGIN}/intentjot/`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('app-ready').waitFor()
  await page.getByTestId('tab-words').click()
  await page.getByTestId('add-statement-Spiritual').click()
  await page.getByTestId('statement-text').waitFor()
  await page.getByRole('button', { name: 'Back' }).click()
  assert((await page.getByText('(empty, tap to write)').count()) === 0, 'backing out saved an empty statement')
  assert((await page.getByText('It is my intention to', { exact: true }).count()) === 0, 'the bare opening was saved')

  const wording = 'It is my intention to walk the dog every morning before breakfast'
  await page.getByTestId('add-statement-Spiritual').click()
  await page.getByTestId('statement-text').fill(wording)
  await page.getByTestId('save-statement').click()
  const card = page.getByText(wording)
  await card.waitFor()
  const box = await card.boundingBox()
  assert(box && box.width <= 360, `text wider than the phone: ${box?.width}`)
  await page.getByRole('button', { name: 'Edit' }).click()
  await page.getByTestId('statement-text').fill('It is my intention to walk the dog every evening')
  await page.getByTestId('save-statement').click()
  await page.getByText('It is my intention to walk the dog every evening').waitFor()

  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('intentjot')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const areas = await new Promise((resolve, reject) => {
      const tx = db.transaction('areas', 'readonly')
      const query = tx.objectStore('areas').getAll()
      query.onsuccess = () => resolve(query.result)
      query.onerror = () => reject(query.error)
    })
    const spiritual = areas.find((area) => area.name === 'Spiritual')
    await new Promise((resolve, reject) => {
      const tx = db.transaction('statements', 'readwrite')
      tx.objectStore('statements').put({
        id: 'blank-test',
        areaId: spiritual.id,
        text: 'It is my intention to',
        versions: [],
        voice: { kind: 'none' },
        pause: null,
        repeats: null,
        order: 9,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      })
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByTestId('app-ready').waitFor()
  await page.getByTestId('tab-words').click()
  await page.getByText('(empty, tap to write)').waitFor()
  await page.getByTestId('edit-blank-test').click()
  await page.getByTestId('statement-text').fill('It is my intention to notice one quiet thing')
  await page.getByTestId('save-statement').click()
  await page.getByText('It is my intention to notice one quiet thing').waitFor()
  assert((await page.getByText('(empty, tap to write)').count()) === 0, 'the blank statement was not replaced')
  assert(!errors.length, errors.join('\n'))
  console.log('statement edit ok')
} finally {
  await browser.close()
  server.kill()
}
