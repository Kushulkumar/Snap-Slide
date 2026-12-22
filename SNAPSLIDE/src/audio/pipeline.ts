import { OnsetDetector } from './onset'
import { extractFeatures, type Features } from './dsp'
import { decide, type ModelScores, type SnapProfile, type Verdict } from './decide'

export const POST_MS = 260
export const PRE_MS = 60
export type Classify = (clip: Float32Array, rate: number) => ModelScores
export interface Detection extends Verdict { atSample: number; features: Features; scores: ModelScores }

/** Onset detection + clip cutting + classification. Used by the live engine and the offline evaluation. */
export class SnapPipeline {
  private ring: Float32Array
  private written = 0
  private pending: number[] = []
  onset: OnsetDetector
  private rate: number
  private classify: Classify
  private opts: () => { threshold: number; profile: SnapProfile | null; minLevel: number }
  private out: (d: Detection) => void
  constructor(
    rate: number,
    classify: Classify,
    opts: () => { threshold: number; profile: SnapProfile | null; minLevel: number },
    out: (d: Detection) => void,
  ) {
    this.rate = rate
    this.classify = classify
    this.opts = opts
    this.out = out
    this.ring = new Float32Array(rate * 3)
    this.onset = new OnsetDetector(rate)
  }
  push(chunk: Float32Array) {
    for (let i = 0; i < chunk.length; i++) this.ring[(this.written + i) % this.ring.length] = chunk[i]
    this.written += chunk.length
    this.onset.minLevel = this.opts().minLevel
    this.pending.push(...this.onset.push(chunk))
    const post = Math.round((this.rate * POST_MS) / 1000)
    while (this.pending.length) {
      const at = this.pending[0]
      const next = this.pending[1]
      const end = next !== undefined ? Math.min(next, at + post) : at + post
      if (this.written < end) break
      this.pending.shift()
      this.analyse(at, end)
    }
  }
  private analyse(at: number, end: number) {
    const start = Math.max(0, at - Math.round((this.rate * PRE_MS) / 1000))
    const clip = new Float32Array(Math.round(this.rate * 0.975)) // YAMNet's window, zero padded
    for (let i = start; i < end; i++) clip[i - start] = this.ring[i % this.ring.length]
    const fromOnset = clip.subarray(Math.max(0, at - start - Math.round(this.rate * 0.002)), end - start)
    const features = extractFeatures(fromOnset, this.rate)
    const scores = this.classify(clip, this.rate)
    const { threshold, profile } = this.opts()
    this.out({ ...decide(features, scores, profile, threshold), atSample: at, features, scores })
  }
}
