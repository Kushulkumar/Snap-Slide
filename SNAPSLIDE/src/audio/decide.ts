import { looksImpulsive, type Features } from './dsp'

export interface ModelScores { snap: number; rival: number; rivalName: string }
export interface SnapProfile { bands: number[]; centroid: number; decay: number; samples: number }
export interface Verdict { isSnap: boolean; confidence: number; reason: string }

/** YAMNet classes that compete with a snap for short percussive sounds. */
export const RIVALS = new Set([
  'Speech', 'Clapping', 'Applause', 'Typing', 'Computer keyboard', 'Typewriter', 'Clicking', 'Knock', 'Tap',
  'Walk, footsteps', 'Music', 'Cough', 'Door', 'Whack, thwack', 'Slap, smack', 'Chopping (food)',
])

export function profileSimilarity(f: Features, p: SnapProfile): number {
  let dot = 0
  for (let i = 0; i < p.bands.length; i++) dot += p.bands[i] * f.bands[i]
  const shape = Math.max(0, (dot - 0.6) / 0.35) // cosine 0.6 -> 0, 0.95 -> 1
  const pitch = Math.max(0, 1 - Math.abs(Math.log2((f.centroid + 1) / (p.centroid + 1))))
  return Math.min(1, shape) * (0.5 + 0.5 * pitch)
}

export function buildProfile(samples: Features[]): SnapProfile {
  const n = samples.length
  const bands = samples[0].bands.map((_, i) => samples.reduce((a, s) => a + s.bands[i], 0) / n)
  const norm = Math.hypot(...bands) || 1
  return {
    bands: bands.map((v) => v / norm),
    centroid: samples.reduce((a, s) => a + s.centroid, 0) / n,
    decay: samples.reduce((a, s) => a + s.decay, 0) / n,
    samples: n,
  }
}

export function decide(f: Features, m: ModelScores, profile: SnapProfile | null, threshold: number): Verdict {
  if (!looksImpulsive(f)) return { isSnap: false, confidence: 0, reason: 'not a short, sharp sound' }
  // Model evidence: how strong the snap class is, discounted when a rival class is much stronger.
  const strength = Math.min(1, m.snap / 0.25)
  const share = m.snap / (m.snap + m.rival + 1e-6)
  const model = strength * Math.min(1, share * 2)
  let confidence = model
  const modelDisagrees = m.rival >= 0.4 && m.rival > m.snap
  if (profile && !modelDisagrees) {
    const sim = profileSimilarity(f, profile)
    // A trained personal profile can lift or, with enough samples, carry a snap the model is unsure about.
    const own = profile.samples >= 5 ? 0.75 * sim : 0
    confidence = Math.max(model, 0.45 * model + 0.55 * sim, own)
  }
  const isSnap = confidence >= threshold
  return { isSnap, confidence, reason: isSnap ? 'finger snap' : `closer to ${m.rivalName.toLowerCase() || 'other noise'}` }
}
