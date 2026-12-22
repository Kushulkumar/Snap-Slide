import { expect, test } from '@playwright/test'

test('nothing leaves this origin while the model runs, even if a library tries', async ({ page, context }) => {
  const reached: string[] = []
  await context.route((u) => u.hostname !== 'localhost', (r) => { reached.push(r.request().url()); return r.abort() })
  await page.addInitScript(() => {
    const w = window as unknown as { blocked: string[] }
    w.blocked = []
    document.addEventListener('securitypolicyviolation', (e) => w.blocked.push(e.blockedURI))
  })
  await page.goto('/#/calibrate')
  await page.getByRole('button', { name: 'Allow and start microphone' }).click()
  await expect(page.getByRole('button', { name: 'Stop microphone' })).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(45_000)
  console.log('Blocked by CSP:', JSON.stringify(await page.evaluate(() => (window as unknown as { blocked: string[] }).blocked)))
  await page.getByRole('button', { name: 'Stop microphone' }).click()
  expect(reached).toEqual([])
  // control: the policy must actively refuse an outside request
  await page.goto('/#/')
  const outcome = await page.evaluate(() => fetch('https://odml.pa.googleapis.com/').then(() => 'sent', () => 'refused'))
  expect(outcome).toBe('refused')
  expect(await page.evaluate(() => (window as unknown as { blocked: string[] }).blocked)).not.toEqual([])
  expect(reached).toEqual([])
})
