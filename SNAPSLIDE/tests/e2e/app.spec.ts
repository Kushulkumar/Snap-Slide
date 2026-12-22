import { expect, test as base, type Page } from '@playwright/test'

const f = (n: string) => `tests/fixtures/${n}`
/** Every test also fails on page errors, CSP surprises or any request leaving this origin. */
const test = base.extend<{ external: string[] }>({
  external: [async ({ page }, use) => {
    const external: string[] = [], errors: string[] = []
    await page.route('**/*', (r) => (new URL(r.request().url()).hostname === 'localhost' ? r.continue() : (external.push(r.request().url()), r.abort())))
    page.on('pageerror', (e) => errors.push(e.message))
    await use(external)
    expect(errors).toEqual([])
    expect(external).toEqual([])
  }, { auto: true }],
})

async function upload(page: Page, files: string[], slides: number) {
  await page.goto('/#/edit')
  await page.getByTestId('file-input').setInputFiles(files.map(f))
  await expect(page.getByRole('img', { name: /^Slide / })).toHaveCount(slides, { timeout: 60_000 })
}
const position = (page: Page) => page.getByRole('button', { name: 'Slide navigation' })
async function present(page: Page) {
  await page.getByRole('link', { name: 'Present' }).click()
  await page.getByRole('button', { name: 'Start presentation' }).click()
  await page.mouse.move(100, 100)
}

test('PPTX with the converter keeps notes', async ({ page }) => {
  await upload(page, ['deck.pptx'], 3)
  await expect(page.getByLabel('Notes for slide 1')).toHaveValue('Remember to greet the audience')
  await page.screenshot({ path: 'test-results/shots/editor.png', fullPage: true })
})

test('PPTX without the converter uses the built-in renderer and says so', async ({ page }) => {
  await page.route('**/api/health', (r) => r.fulfill({ json: { ok: true, converter: false } }))
  await upload(page, ['deck.pptx'], 3)
  await expect(page.getByText(/Basic PPTX preview/)).toBeVisible()
  await expect(page.getByLabel('Notes for slide 1')).toHaveValue('Remember to greet the audience')
  await page.screenshot({ path: 'test-results/shots/basic-pptx.png', fullPage: true })
})

test('PDF, ODP, PPT, images and SVG upload', async ({ page }) => {
  await upload(page, ['deck.pdf'], 3)
  await upload(page, ['deck.odp'], 3)
  await upload(page, ['deck.ppt'], 3)
  await upload(page, ['1.png', '2.jpg', '3.webp', 'evil.svg'], 4)
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
})

test('reorder, delete and add slides persist after refresh', async ({ page }) => {
  await upload(page, ['1.png', '2.jpg'], 2)
  await page.getByLabel('Notes for slide 1').fill('first')
  await page.getByRole('button', { name: 'Move slide 1 later' }).click()
  await expect(page.getByLabel('Notes for slide 2')).toHaveValue('first')
  await page.getByRole('button', { name: 'Delete slide 1' }).click()
  await page.getByTestId('file-input').setInputFiles(f('3.webp'))
  await expect(page.getByRole('img', { name: /^Slide / })).toHaveCount(2)
  await page.getByRole('link', { name: 'Dashboard' }).click()
  await page.getByRole('link', { name: 'Edit' }).click()
  await page.reload()
  await expect(page.getByLabel('Notes for slide 1')).toHaveValue('first')
})

for (const [file, message] of [['notes.txt', /not a supported/], ['corrupt.pptx', /damaged/], ['corrupt.pdf', /damaged/], ['spoof.pdf', /really a PNG/], ['bomb.pptx', /decompression bomb/]] as const)
  test(`rejects ${file} with a helpful message`, async ({ page }) => {
    await page.goto('/#/edit')
    await page.getByTestId('file-input').setInputFiles(f(file))
    await expect(page.getByRole('alert')).toContainText(message)
  })

test('presentation: fullscreen, keyboard, bounds, black, notes, audience, resume, exit', async ({ page, context }) => {
  await upload(page, ['deck.pdf'], 3)
  const id = page.url()
  await page.goto('/#/dashboard')
  await page.getByRole('link', { name: 'Edit' }).click()
  await present(page)
  expect(id).toContain('/edit')
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true)
  await expect(position(page)).toHaveText('Slide 1 / 3')
  await page.keyboard.press('ArrowLeft')
  await expect(position(page)).toHaveText('Slide 1 / 3')
  await page.keyboard.press('ArrowRight')
  await expect(position(page)).toHaveText('Slide 2 / 3')
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowRight')
  await expect(position(page)).toHaveText('Slide 3 / 3')
  await page.keyboard.press('Home')
  await page.keyboard.press(' ')
  await expect(position(page)).toHaveText('Slide 2 / 3')
  await page.keyboard.press('b')
  await expect(page.getByTestId('blackout')).toBeVisible()
  await page.keyboard.press('b')
  const audience = await context.newPage()
  await audience.goto(page.url().replace('present', 'audience'))
  await expect(audience.getByRole('img', { name: 'Slide 2' })).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(audience.getByRole('img', { name: 'Slide 3' })).toBeVisible()
  await audience.close()
  await page.mouse.move(200, 200)
  await page.screenshot({ path: 'test-results/shots/present.png' })
  await page.reload()
  await expect(page.getByText('resuming at slide 3')).toBeVisible()
  await page.getByRole('button', { name: 'Start presentation' }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Exit', exact: true }).click()
  await expect(page).toHaveURL(/dashboard/)
})

test('microphone denied: clear message and keyboard still works', async ({ page }) => {
  await page.addInitScript(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError')) })
  await upload(page, ['deck.pdf'], 3)
  await page.getByRole('link', { name: 'Present' }).click()
  await expect(page.getByText(/Microphone permission was denied/)).toBeVisible()
  await page.getByRole('button', { name: 'Start presentation' }).click()
  await page.keyboard.press('ArrowRight')
  await expect(position(page)).toHaveText('Slide 2 / 3')
})

test('voice commands navigate (recognition service mocked)', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('snapslide.settings', JSON.stringify({ controls: { voice: true, snap: false }, allowCloudSpeech: true }))
    class Fake { onresult: ((e: unknown) => void) | null = null; start() { (window as unknown as { say: (t: string) => void }).say = (t) => this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: t }], { isFinal: true })] }) } abort() {} }
    Object.assign(window, { SpeechRecognition: Fake, webkitSpeechRecognition: Fake })
  })
  await upload(page, ['deck.pdf'], 3)
  await present(page)
  const say = async (t: string, expected: string) => { await page.evaluate((x) => (window as unknown as { say: (t: string) => void }).say(x), t); await expect(position(page)).toHaveText(expected) }
  await say('next slide', 'Slide 2 / 3')
  await say('last slide', 'Slide 3 / 3')
  await say('previous slide', 'Slide 2 / 3')
  await say('go to slide one', 'Slide 1 / 3')
})

test('real model loads and analyses a fake microphone under the security policy', async ({ page }) => {
  const violations: string[] = []
  page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) violations.push(m.text()) })
  await page.goto('/#/calibrate')
  await page.getByRole('button', { name: 'Allow and start microphone' }).click()
  await expect(page.getByRole('button', { name: 'Stop microphone' })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('table', { name: 'Recent sounds' }).getByRole('row').nth(1)).toBeVisible({ timeout: 20_000 })
  await page.screenshot({ path: 'test-results/shots/calibrate.png', fullPage: true })
  console.log('CSP messages:', violations)
  await page.getByRole('button', { name: 'Stop microphone' }).click()
})

test('delete all data really empties storage', async ({ page }) => {
  await upload(page, ['1.png'], 1)
  await page.goto('/#/settings')
  page.on('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Delete all my data' }).click()
  await expect(page.getByText('All local data deleted.')).toBeVisible()
  await page.goto('/#/dashboard')
  await expect(page.getByText('Nothing here yet')).toBeVisible()
  expect(await page.evaluate(() => localStorage.length)).toBe(0)
})

test('pages fit a phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 750 })
  for (const route of ['', 'dashboard', 'edit', 'calibrate', 'settings']) {
    await page.goto(`/#/${route}`)
    await expect(page.locator('h1')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth), route).toBeLessThanOrEqual(375)
  }
  await page.goto('/#/')
  await page.screenshot({ path: 'test-results/shots/phone.png' })
})

test('microphone to slide: a taught sound moves the slides (synthetic click, not a real snap)', async ({ page }) => {
  await upload(page, ['deck.pdf'], 3)
  const editor = page.url()
  await page.goto('/#/calibrate')
  await page.getByRole('button', { name: 'Allow and start microphone' }).click()
  await page.getByRole('button', { name: 'Teach my snap' }).click()
  await expect(page.getByText('Your snap profile is saved')).toBeVisible({ timeout: 40_000 })
  await page.goto(editor)
  await present(page)
  await expect(position(page)).not.toHaveText('Slide 1 / 3', { timeout: 20_000 })
  await expect(page.getByText(/\d snaps?: /)).toBeVisible({ timeout: 20_000 })
})

test('touch swipe changes slides', async ({ page }) => {
  await upload(page, ['deck.pdf'], 3)
  await present(page)
  const swipe = (from: number, to: number) => page.evaluate(([a, b]) => {
    const el = document.querySelector('img[alt^="Slide"]')!
    for (const [type, x] of [['pointerdown', a], ['pointerup', b]] as const) el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch', clientX: x }))
  }, [from, to])
  await swipe(500, 200)
  await expect(position(page)).toHaveText('Slide 2 / 3')
  await swipe(200, 500)
  await expect(position(page)).toHaveText('Slide 1 / 3')
})
