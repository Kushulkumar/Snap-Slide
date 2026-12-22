// False-trigger evaluation on ESC-50. Usage: node scripts/eval.mjs /path/to/ESC-50
import { createServer } from 'vite'
import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const esc = path.resolve(process.argv[2] ?? '')
const rows = readFileSync(path.join(esc, 'meta/esc50.csv'), 'utf8').trim().split('\n').slice(1).map((l) => l.split(','))
const server = await createServer({ configFile: false, server: { port: 5199, fs: { allow: ['.', esc] } }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch()
const page = await browser.newPage()
await page.goto('http://localhost:5199/eval.html')
await page.waitForFunction(() => 'run' in window)
const by = {}
for (const [file, , , category] of rows) {
  const r = await page.evaluate(([u]) => window.run(u, 0.5), [`/@fs${esc}/audio/${file}`])
  const c = (by[category] ??= { clips: 0, onsets: 0, falseSnaps: 0, clipsTriggered: 0 })
  c.clips++; c.onsets += r.onsets; c.falseSnaps += r.snaps; c.clipsTriggered += r.snaps ? 1 : 0
}
const total = Object.values(by).reduce((a, c) => ({ clips: a.clips + c.clips, onsets: a.onsets + c.onsets, falseSnaps: a.falseSnaps + c.falseSnaps, clipsTriggered: a.clipsTriggered + c.clipsTriggered }))
console.log(JSON.stringify({ total, by }))
await browser.close(); await server.close()
