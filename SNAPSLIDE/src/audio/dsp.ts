/** Pure signal analysis: no browser APIs, so it is unit-testable and shared by live and offline use. */
export function fftPower(x: Float32Array): Float32Array {
  const n = x.length // power of two
  const re = Float64Array.from(x)
  const im = new Float64Array(n)
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) [re[i], re[j]] = [re[j], re[i]]
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len
    for (let i = 0; i < n; i += len)
      for (let k = 0; k < len / 2; k++) {
        const c = Math.cos(a * k), s = Math.sin(a * k)
        const p = i + k, q = p + len / 2
        const tr = re[q] * c - im[q] * s, ti = re[q] * s + im[q] * c
        re[q] = re[p] - tr; im[q] = im[p] - ti
        re[p] += tr; im[p] += ti
      }
  }
  const out = new Float32Array(n / 2)
  for (let i = 0; i < n / 2; i++) out[i] = re[i] * re[i] + im[i] * im[i]
  return out
}

export const rms = (x: Float32Array) => {
  let s = 0
  for (const v of x) s += v * v
  return Math.sqrt(s / (x.length || 1))
}

export interface Features {
  centroid: number // Hz
  lowRatio: number // share of energy below 500 Hz
  snapBandRatio: number // share of energy in 1.2-7 kHz
  decay: number // level 70-110 ms after onset relative to onset level
  bands: number[] // normalised log-spaced spectral shape, used for personal snap matching
}

/** `clip` must start at (or a few ms before) the onset. */
export function extractFeatures(clip: Float32Array, rate: number): Features {
  const n = 1024
  const frame = new Float32Array(n)
  // Window only the tail, so the attack itself is not attenuated.
  for (let i = 0; i < n && i < clip.length; i++) {
    const t = i / n
    frame[i] = clip[i] * (t < 0.75 ? 1 : Math.cos(((t - 0.75) / 0.25) * (Math.PI / 2)) ** 2)
  }
  const p = fftPower(frame)
  const hz = rate / n
  let total = 1e-12, weighted = 0, low = 0, mid = 0
  const bands = new Array<number>(20).fill(0)
  const lo = 200, hi = Math.min(10000, rate / 2)
  for (let i = 1; i < p.length; i++) {
    const f = i * hz
    total += p[i]; weighted += p[i] * f
    if (f < 500) low += p[i]
    if (f >= 1200 && f <= 7000) mid += p[i]
    if (f >= lo && f < hi) bands[Math.floor((Math.log(f / lo) / Math.log(hi / lo)) * bands.length)] += p[i]
  }
  const logs = bands.map((b) => Math.log10(b + 1e-9))
  const mean = logs.reduce((a, b) => a + b, 0) / logs.length
  const norm = Math.hypot(...logs.map((v) => v - mean)) || 1
  const head = rms(clip.subarray(0, Math.floor(rate * 0.02)))
  const tail = rms(clip.subarray(Math.floor(rate * 0.07), Math.floor(rate * 0.11)))
  return {
    centroid: weighted / total,
    lowRatio: low / total,
    snapBandRatio: mid / total,
    decay: tail / (head || 1e-9),
    bands: logs.map((v) => (v - mean) / norm),
  }
}

/** Cheap rejection of sounds that are physically unlike a snap (thumps, sustained speech or music). */
export function looksImpulsive(f: Features): boolean {
  return f.decay < 0.45 && f.lowRatio < 0.45 && f.snapBandRatio > 0.3 && f.centroid > 900 && f.centroid < 8000
}
