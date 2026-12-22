// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SnapSequencer } from '../../src/audio/sequencer'
import { OnsetDetector } from '../../src/audio/onset'
import { extractFeatures, looksImpulsive } from '../../src/audio/dsp'
import { buildProfile, decide } from '../../src/audio/decide'
import { SnapPipeline, type Detection } from '../../src/audio/pipeline'
import { identify, inspectZip } from '../../src/files/validate'
import { sanitizeSvg } from '../../src/files/svg'
import { parseCommand } from '../../src/control/voice'
import { DEFAULTS, thresholds } from '../../src/storage/prefs'

const RATE = 48000
const fx = (n: string) => new Uint8Array(readFileSync(`tests/fixtures/${n}`))
/** Synthetic decaying 2.6 kHz noisy burst. It exercises the signal path; it is NOT a real finger snap. */
const burst = (ms = 40, hz = 2600) => Float32Array.from({ length: (RATE * ms) / 1000 }, (_, i) => 0.6 * Math.exp(-i / (RATE * 0.006)) * Math.sin((2 * Math.PI * hz * i) / RATE + Math.sin(i * 12.9898) * 1.5))
const tone = (hz: number, s = 0.5) => Float32Array.from({ length: RATE * s }, (_, i) => 0.3 * Math.sin((2 * Math.PI * hz * i) / RATE))
function stream(times: number[], seconds = 2) {
  const x = new Float32Array(RATE * seconds)
  times.forEach((t) => x.set(burst(), Math.round(t * RATE)))
  return x
}

describe('signal analysis', () => {
  it('finds one onset per burst and none in silence or a steady tone', () => {
    expect(new OnsetDetector(RATE).push(stream([0.3, 0.8, 1.2]))).toHaveLength(3)
    expect(new OnsetDetector(RATE).push(new Float32Array(RATE))).toHaveLength(0)
    expect(new OnsetDetector(RATE).push(tone(300, 2)).length).toBeLessThanOrEqual(1)
  })
  it('accepts a short sharp burst but not sustained or low sounds', () => {
    expect(looksImpulsive(extractFeatures(burst(200), RATE))).toBe(true)
    expect(looksImpulsive(extractFeatures(tone(2500), RATE))).toBe(false)
    const thump = Float32Array.from({ length: RATE / 5 }, (_, i) => 0.6 * Math.exp(-i / (RATE * 0.03)) * Math.sin((2 * Math.PI * 120 * i) / RATE))
    expect(looksImpulsive(extractFeatures(thump, RATE))).toBe(false)
  })
})

describe('decision', () => {
  const f = extractFeatures(burst(200), RATE)
  it('needs model evidence or a matching personal profile', () => {
    expect(decide(f, { snap: 0.6, rival: 0.05, rivalName: 'Tap' }, null, 0.5).isSnap).toBe(true)
    expect(decide(f, { snap: 0.02, rival: 0.7, rivalName: 'Typing' }, null, 0.5).isSnap).toBe(false)
    const profile = buildProfile(Array(8).fill(f))
    expect(decide(f, { snap: 0.01, rival: 0.1, rivalName: 'Tap' }, profile, 0.5).isSnap).toBe(true)
    expect(decide(f, { snap: 0.01, rival: 0.8, rivalName: 'Typing' }, profile, 0.5).isSnap).toBe(false)
  })
  it('sensitivity lowers the bar', () => {
    expect(thresholds(1, 0.002).threshold).toBeLessThan(thresholds(0, 0.002).threshold)
  })
  it('pipeline reports two bursts as two detections', () => {
    const out: Detection[] = []
    const p = new SnapPipeline(RATE, () => ({ snap: 0.8, rival: 0, rivalName: '' }), () => ({ threshold: 0.5, profile: null, minLevel: 0.012 }), (d) => out.push(d))
    const x = stream([0.3, 0.55])
    for (let i = 0; i < x.length; i += 512) p.push(x.subarray(i, i + 512))
    expect(out.map((d) => d.isSnap)).toEqual([true, true])
  })
})

describe('snap counting', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
  const make = (maxSnaps = 3) => {
    const got: number[] = []
    const s = new SnapSequencer(() => ({ gapMs: 500, cooldownMs: 700, maxSnaps }), (n) => got.push(n), () => Date.now())
    return { s, got }
  }
  it('waits for the window before reporting a single snap', () => {
    const { s, got } = make()
    s.snap(); vi.advanceTimersByTime(499); expect(got).toEqual([])
    vi.advanceTimersByTime(2); expect(got).toEqual([1])
  })
  it('reports a double snap once, never as next', () => {
    const { s, got } = make()
    s.snap(); vi.advanceTimersByTime(250); s.snap(); vi.advanceTimersByTime(600)
    expect(got).toEqual([2])
  })
  it('counts three, ignores echoes and respects the cooldown', () => {
    const { s, got } = make()
    s.snap(); vi.advanceTimersByTime(30); s.snap()
    vi.advanceTimersByTime(200); s.snap(); vi.advanceTimersByTime(200); s.snap()
    expect(got).toEqual([3])
    vi.advanceTimersByTime(300); s.snap(); vi.advanceTimersByTime(900)
    expect(got).toEqual([3])
  })
  it('still pairs a slow double snap when analysis lags behind the sound', () => {
    const got: number[] = []
    const s = new SnapSequencer(() => ({ gapMs: 500, cooldownMs: 700, maxSnaps: 3, latencyMs: 320 }), (n) => got.push(n), () => Date.now())
    const start = Date.now()
    vi.advanceTimersByTime(270); s.snap(start)
    vi.advanceTimersByTime(450); s.snap(start + 450) // arrives 720 ms after the first snap happened
    vi.advanceTimersByTime(1000)
    expect(got).toEqual([2])
  })
  it('defaults map 1/2/3 snaps to next/previous/end', () => {
    expect(DEFAULTS.commands).toMatchObject({ next: 1, prev: 2, end: 3, pause: 0 })
  })
})

describe('file checks', () => {
  it('identifies real files by content', () => {
    for (const [n, k] of [['deck.pptx', 'pptx'], ['deck.pdf', 'pdf'], ['deck.odp', 'odp'], ['deck.ppt', 'ppt'], ['1.png', 'png'], ['2.jpg', 'jpg'], ['3.webp', 'webp'], ['evil.svg', 'svg']]) expect(identify(n, fx(n))).toBe(k)
  })
  it('rejects spoofed, unsupported, truncated, bomb and empty files', () => {
    expect(() => identify('spoof.pdf', fx('spoof.pdf'))).toThrow(/really a PNG/)
    expect(() => identify('notes.txt', fx('notes.txt'))).toThrow(/not a supported/)
    expect(() => identify('corrupt.pptx', fx('corrupt.pptx'))).toThrow(/damaged/)
    expect(() => identify('bomb.pptx', fx('bomb.pptx'))).toThrow(/decompression bomb/)
    expect(() => identify('a.png', new Uint8Array())).toThrow(/empty/)
  })
  it('refuses path traversal inside archives', () => {
    const zip = fx('deck.pptx').slice()
    const at = Buffer.from(zip).lastIndexOf('[Content_Types].xml')
    zip.set(Buffer.from('../ontent_Types].xml'), at)
    expect(() => inspectZip(zip)).toThrow(/unsafe internal paths/)
  })
  it('strips active and external content from SVG', () => {
    const clean = sanitizeSvg(new TextDecoder().decode(fx('evil.svg')))
    expect(clean).toContain('rect')
    expect(clean).not.toMatch(/script|onload|foreignObject|iframe|evil\.example/i)
  })
})

describe('voice phrases', () => {
  it('parses the documented commands only', () => {
    expect(parseCommand('Next slide.')).toEqual({ type: 'next' })
    expect(parseCommand('go to slide five')).toEqual({ type: 'goto', slide: 5 })
    expect(parseCommand('go to slide twenty one')).toEqual({ type: 'goto', slide: 21 })
    expect(parseCommand('go to slide 12')).toEqual({ type: 'goto', slide: 12 })
    expect(parseCommand('and on the next slide we see')).toBeNull()
  })
})
