import { AudioClassifier, FilesetResolver } from '@mediapipe/tasks-audio'
import { RIVALS, type ModelScores } from './decide'
import type { Classify } from './pipeline'

let cached: Promise<Classify> | null = null

/** Loads YAMNet from this site only (no CDN). */
export function loadClassifier(base = import.meta.env.BASE_URL): Promise<Classify> {
  cached ??= (async () => {
    const files = await FilesetResolver.forAudioTasks(`${base}wasm`)
    const c = await AudioClassifier.createFromOptions(files, {
      baseOptions: { modelAssetPath: `${base}models/yamnet.tflite` },
    })
    return (clip: Float32Array, rate: number): ModelScores => {
      const cats = c.classify(clip, rate)[0]?.classifications[0]?.categories ?? []
      const out: ModelScores = { snap: 0, rival: 0, rivalName: '' }
      for (const x of cats) {
        if (x.categoryName === 'Finger snapping') out.snap = x.score
        else if (RIVALS.has(x.categoryName) && x.score > out.rival) {
          out.rival = x.score
          out.rivalName = x.categoryName
        }
      }
      return out
    }
  })().catch((e) => {
    cached = null
    throw e
  })
  return cached
}
