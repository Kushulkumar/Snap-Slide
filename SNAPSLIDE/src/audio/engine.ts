import { loadClassifier } from './model'
import { SnapPipeline, POST_MS, type Detection } from './pipeline'
import { SnapSequencer } from './sequencer'
import { rms } from './dsp'
import { loadProfile, loadSettings, thresholds, type SnapAction } from '../storage/prefs'
import { UserError } from '../files/validate'

export interface EngineEvents {
  level?: (rms: number) => void
  detection?: (d: Detection) => void
  command?: (action: SnapAction, snaps: number) => void
  problem?: (e: UserError) => void
}

export function micError(e: unknown): UserError {
  const name = (e as Error)?.name
  if (e instanceof UserError) return e
  if (name === 'NotAllowedError' || name === 'SecurityError') return new UserError('Microphone permission was denied.', 'Click the lock icon in the address bar, allow the microphone, then try again.')
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return new UserError('That microphone is not available.', 'Connect a microphone or pick another device.')
  if (name === 'NotReadableError') return new UserError('The microphone is in use or blocked by Windows.', 'Close other apps using it and check Windows Settings > Privacy > Microphone.')
  return new UserError('Audio processing could not start.', 'Reload the page. Keyboard and on-screen controls still work.')
}

export class SoundEngine {
  private ctx?: AudioContext
  private stream?: MediaStream
  private pipeline?: SnapPipeline
  private calibrating: number[] | null = null
  private meterAt = 0
  private generation = 0
  events: EngineEvents
  private seq = new SnapSequencer(
    () => {
      const s = loadSettings()
      return { gapMs: s.gapMs, cooldownMs: s.cooldownMs, latencyMs: POST_MS + 60, maxSnaps: Math.max(1, ...Object.values(s.commands)) }
    },
    (n) => {
      const hit = (Object.entries(loadSettings().commands) as [SnapAction, number][]).find(([, c]) => c === n)
      if (hit) this.events.command?.(hit[0], n)
    },
  )
  constructor(events: EngineEvents) { this.events = events }

  async start() {
    this.stop()
    const gen = this.generation
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode)
      throw new UserError('This browser cannot access the microphone here.', 'Use current Chrome or Edge on http://localhost or HTTPS.')
    const settings = loadSettings()
    const classify = await loadClassifier().catch(() => {
      throw new UserError('The sound classification model could not load.', 'Reload the page. Snap control stays off until it loads.')
    })
    try {
      // Browser "enhancements" remove exactly the sharp transients we need.
      const audio: MediaTrackConstraints = { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      const stream = await navigator.mediaDevices
        .getUserMedia({ audio: settings.deviceId ? { ...audio, deviceId: { exact: settings.deviceId } } : audio })
        .catch((e) => (settings.deviceId && e.name === 'OverconstrainedError' ? navigator.mediaDevices.getUserMedia({ audio }) : Promise.reject(e)))
      if (gen !== this.generation) return stream.getTracks().forEach((t) => t.stop())
      this.stream = stream
      const ctx = new AudioContext()
      this.ctx = ctx
      await ctx.audioWorklet.addModule(`${import.meta.env.BASE_URL}capture-worklet.js`)
      if (gen !== this.generation) return
      const node = new AudioWorkletNode(ctx, 'snapslide-capture')
      ctx.createMediaStreamSource(stream).connect(node)
      let profile = loadProfile()
      let profileAt = 0
      this.pipeline = new SnapPipeline(ctx.sampleRate, classify, () => {
        if (performance.now() - profileAt > 1000) { profile = loadProfile(); profileAt = performance.now() }
        const s = loadSettings()
        return { ...thresholds(s.sensitivity, s.noiseFloor), profile }
      }, (d) => {
        if (this.calibrating) return
        this.events.detection?.(d)
        if (d.isSnap) this.seq.snap(performance.now() - ((ctx.currentTime * ctx.sampleRate - this.sampleBase - d.atSample) / ctx.sampleRate) * 1000)
      })
      this.pipeline.onset.noiseFloor = settings.noiseFloor
      this.sampleBase = -1
      let received = 0
      node.port.onmessage = (m: MessageEvent<Float32Array>) => {
        received += m.data.length
        this.sampleBase = ctx.currentTime * ctx.sampleRate - received
        const level = rms(m.data)
        this.calibrating?.push(level)
        if (performance.now() - this.meterAt > 50) { this.meterAt = performance.now(); this.events.level?.(level) }
        try {
          this.pipeline?.push(m.data)
        } catch {
          this.events.problem?.(new UserError('Audio analysis failed.', 'Restart the microphone or use keyboard controls.'))
          this.stop()
        }
      }
      stream.getAudioTracks()[0].onended = () => {
        this.stop()
        this.events.problem?.(new UserError('The microphone disconnected.', 'Reconnect it and press Restart microphone.'))
      }
      document.addEventListener('visibilitychange', this.resume)
      await this.resume()
    } catch (e) {
      this.stop()
      throw micError(e)
    }
  }
  private sampleBase = 0
  private resume = async () => { if (this.ctx?.state === 'suspended' && !document.hidden) await this.ctx.resume().catch(() => {}) }

  /** Measures room noise; detections are ignored while it runs. */
  async calibrate(ms = 3000): Promise<number> {
    this.calibrating = []
    this.seq.reset()
    await new Promise((r) => setTimeout(r, ms))
    const levels = (this.calibrating ?? []).sort((a, b) => a - b)
    this.calibrating = null
    if (levels.length < 10 || levels[levels.length - 1] === 0) throw new UserError('No audio is arriving from this microphone.', 'Check that it is not muted, or choose another device.')
    const floor = levels[Math.floor(levels.length * 0.8)]
    if (floor > 0.08) throw new UserError('The room or microphone is too noisy for reliable detection.', 'Move to a quieter place or use a closer microphone.')
    if (this.pipeline) this.pipeline.onset.noiseFloor = floor
    return floor
  }
  get running() { return !!this.stream }
  stop() {
    this.generation++
    document.removeEventListener('visibilitychange', this.resume)
    this.seq.reset()
    this.stream?.getTracks().forEach((t) => { t.onended = null; t.stop() })
    void this.ctx?.close().catch(() => {})
    this.stream = this.ctx = this.pipeline = undefined
  }
}
