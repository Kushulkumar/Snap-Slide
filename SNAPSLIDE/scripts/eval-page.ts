import { loadClassifier } from '../src/audio/model'
import { SnapPipeline, type Detection } from '../src/audio/pipeline'

const ctx = new OfflineAudioContext(1, 1, 48000)
async function run(url: string, threshold: number) {
  const classify = await loadClassifier('/')
  const audio = await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer())
  const data = audio.getChannelData(0)
  const found: Detection[] = []
  const p = new SnapPipeline(48000, classify, () => ({ threshold, profile: null, minLevel: 0.008 }), (d) => found.push(d))
  p.push(new Float32Array(4800))
  for (let i = 0; i < data.length; i += 512) p.push(data.subarray(i, i + 512))
  p.push(new Float32Array(24000))
  return { onsets: found.length, snaps: found.filter((d) => d.isSnap).length, maxSnapScore: Math.max(0, ...found.map((d) => d.scores.snap)) }
}
Object.assign(window, { run })
