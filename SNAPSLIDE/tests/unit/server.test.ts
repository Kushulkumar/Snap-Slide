import { readFileSync } from 'node:fs'
import { request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../../server/server.mjs'

const app = createApp()
let base = ''
beforeAll(async () => { await new Promise<void>((r) => app.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${(app.address() as AddressInfo).port}` })
afterAll(() => { app.close() })
const post = (type: string, body: Uint8Array, headers: Record<string, string> = { 'X-Snapslide': '1' }) => fetch(`${base}/api/convert?type=${type}`, { method: 'POST', headers, body: body as BodyInit })
const raw = (path: string, headers = {}) => new Promise<number>((res) => { request(`${base}`, { path, headers }, (r) => { r.resume(); res(r.statusCode!) }).end() })

describe('server', () => {
  it('sends security headers', async () => {
    const h = (await fetch(`${base}/api/health`)).headers
    expect(h.get('content-security-policy')).toContain("default-src 'self'")
    expect(h.get('content-security-policy')).toContain("frame-ancestors 'none'")
    expect(h.get('x-content-type-options')).toBe('nosniff')
    expect(h.get('x-frame-options')).toBe('DENY')
  })
  it('refuses traversal, foreign hosts and cross-site or malformed conversions', async () => {
    expect(await raw('/..%2f..%2fpackage.json')).toBe(404)
    expect(await raw('/', { Host: 'attacker.example' })).toBe(421)
    const deck = new Uint8Array(readFileSync('tests/fixtures/deck.pptx'))
    expect((await post('pptx', deck, {})).status).toBe(403)
    expect((await post('pptx', deck, { 'X-Snapslide': '1', Origin: 'https://attacker.example' })).status).toBe(403)
    expect((await post('exe', deck)).status).toBe(400)
    expect((await post('pptx', new TextEncoder().encode('hello'))).status).toBe(415)
  })
  it.each(['pptx', 'ppt', 'odp'])('converts %s to PDF with LibreOffice', async (t) => {
    const r = await post(t, new Uint8Array(readFileSync(`tests/fixtures/deck.${t}`)))
    expect(r.status).toBe(200)
    expect(Buffer.from(await r.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-')
  }, 60_000)
})
