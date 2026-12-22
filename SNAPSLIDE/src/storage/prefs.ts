import type { SnapProfile } from '../audio/decide'

export type SnapAction = 'next' | 'prev' | 'end' | 'pause' | 'black'
export interface Settings {
  commands: Record<SnapAction, number> // snaps needed, 0 = disabled
  sensitivity: number // 0..1
  gapMs: number
  cooldownMs: number
  deviceId: string
  noiseFloor: number
  controls: { snap: boolean; voice: boolean; keyboard: boolean; mouse: boolean; touch: boolean }
  voiceLang: string
  allowCloudSpeech: boolean
  theme: 'dark' | 'light'
  targetMinutes: number
  confirmExit: boolean
}
export const DEFAULTS: Settings = {
  commands: { next: 1, prev: 2, end: 3, pause: 0, black: 0 },
  sensitivity: 0.5, gapMs: 500, cooldownMs: 700, deviceId: '', noiseFloor: 0.002,
  controls: { snap: true, voice: false, keyboard: true, mouse: true, touch: true },
  voiceLang: 'en-IN', allowCloudSpeech: false, theme: 'dark', targetMinutes: 0, confirmExit: true,
}
export interface Stats { slidesPresented: number; seconds: number; snapCommands: number; rejected: number; navCommands: number; sessions: number }
export const EMPTY_STATS: Stats = { slidesPresented: 0, seconds: 0, snapCommands: 0, rejected: 0, navCommands: 0, sessions: 0 }

function read<T>(key: string, fallback: T): T {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null')
    return v ?? fallback
  } catch {
    return fallback
  }
}
function write(key: string, v: unknown) {
  try { localStorage.setItem(key, JSON.stringify(v)) } catch { /* private mode: keep running */ }
}
export function loadSettings(): Settings {
  const s = read<Partial<Settings>>('snapslide.settings', {})
  const commands = { ...DEFAULTS.commands, ...s.commands }
  // Settings saved before "end" existed used three snaps for pause.
  if (s.commands && s.commands.end === undefined && commands.pause === 3) commands.pause = 0
  return { ...DEFAULTS, ...s, commands, controls: { ...DEFAULTS.controls, ...s.controls } }
}
export const saveSettings = (s: Settings) => write('snapslide.settings', s)
export const loadStats = () => ({ ...EMPTY_STATS, ...read<Partial<Stats>>('snapslide.stats', {}) })
export function addStats(d: Partial<Stats>) {
  const s = loadStats()
  for (const k of Object.keys(d) as (keyof Stats)[]) s[k] += d[k] ?? 0
  write('snapslide.stats', s)
}
export const loadProfile = () => read<SnapProfile | null>('snapslide.profile', null)
export const saveProfile = (p: SnapProfile | null) => write('snapslide.profile', p)
/** Sensitivity slider -> confidence needed and minimum onset loudness. */
export const thresholds = (sensitivity: number, noiseFloor: number) => ({
  threshold: 0.8 - sensitivity * 0.6,
  minLevel: Math.max(noiseFloor * 4, 0.014 - sensitivity * 0.012),
})
