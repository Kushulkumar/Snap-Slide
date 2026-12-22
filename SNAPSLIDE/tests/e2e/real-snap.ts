/**
 * Plays a real finger-snap recording into a fake microphone and checks what the slides do.
 * The recordings are not shipped; without tests/fixtures/real/*.wav these tests are skipped.
 */
import { expect, test } from '@playwright/test'
import { existsSync } from 'node:fs'

const EXPECT = { one: 'Slide 3 / 3', two: 'Slide 1 / 3', three: 'ended' }

export function realSnapTest(n: keyof typeof EXPECT) {
  const wav = `tests/fixtures/real/${n}.wav`
  test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`] } })
  test(`real snap recording x ${n}, no teaching, default settings`, async ({ page }) => {
    test.skip(!existsSync(wav), 'no real recording supplied')
    await page.goto('/#/edit')
    await page.getByTestId('file-input').setInputFiles('tests/fixtures/deck.pdf')
    await expect(page.getByRole('img', { name: /^Slide / })).toHaveCount(3)
    await page.getByRole('link', { name: 'Present' }).click()
    await page.getByRole('button', { name: 'Start presentation' }).click()
    await page.keyboard.press('ArrowRight') // start in the middle so both directions can be seen
    await page.mouse.move(100, 100)
    const position = page.getByRole('button', { name: 'Slide navigation' })
    await expect(position).toHaveText('Slide 2 / 3')
    if (n === 'three') {
      await expect(page.getByTestId('ended')).toBeVisible({ timeout: 20_000 })
      await page.waitForTimeout(1500)
      await page.screenshot({ path: 'test-results/shots/ended.png' })
      await page.keyboard.press('ArrowLeft')
      await expect(position).toHaveText('Slide 2 / 3')
    } else {
      await expect(position).toHaveText(EXPECT[n], { timeout: 20_000 })
      await page.waitForTimeout(2000) // exactly one command, no repeats
      await expect(position).toHaveText(EXPECT[n])
    }
  })
}
