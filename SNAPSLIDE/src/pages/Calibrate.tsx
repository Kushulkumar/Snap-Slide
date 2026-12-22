import { useEffect, useRef, useState } from 'react'
import { Mic, MicOff } from 'lucide-react'
import { SoundEngine, micError } from '../audio/engine'
import { buildProfile } from '../audio/decide'
import { looksImpulsive, type Features } from '../audio/dsp'
import type { Detection } from '../audio/pipeline'
import { loadProfile, loadSettings, saveProfile, saveSettings, type Settings, type SnapAction } from '../storage/prefs'
import { ErrorNote } from '../ui/bits'
import type { UserError } from '../files/validate'

export const ACTION_LABEL: Record<SnapAction, string> = { next: 'Next slide', prev: 'Previous slide', end: 'End presentation (black screen)', pause: 'Pause / resume', black: 'Black screen' }
const TRAIN = 8

export function Calibrate({ back }: { back: string }) {
  const [s, setS] = useState<Settings>(loadSettings)
  const [on, setOn] = useState(false)
  const [starting, setStarting] = useState(false)
  const [level, setLevel] = useState(0)
  const [log, setLog] = useState<(Detection & { key: number })[]>([])
  const [command, setCommand] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState<UserError | null>(null)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [profile, setProfile] = useState(loadProfile)
  const [training, setTraining] = useState<Features[] | null>(null)
  const trainRef = useRef<Features[] | null>(null)
  const engine = useRef<SoundEngine | null>(null)

  const update = (patch: Partial<Settings>) => { const next = { ...loadSettings(), ...patch }; saveSettings(next); setS(next) }
  const listDevices = () => navigator.mediaDevices?.enumerateDevices().then((d) => setDevices(d.filter((x) => x.kind === 'audioinput' && x.deviceId))).catch(() => {})

  useEffect(() => {
    let key = 0
    const e = new SoundEngine({
      level: setLevel,
      detection: (d) => {
        setLog((l) => [{ ...d, key: key++ }, ...l].slice(0, 8))
        const t = trainRef.current
        // Only accept examples the detector could later recognise.
        if (t && !looksImpulsive(d.features)) setStatus('That sound was not sharp or clear enough to learn. Snap closer to the microphone.')
        if (t && looksImpulsive(d.features)) {
          t.push(d.features)
          setTraining([...t])
          if (t.length >= TRAIN) {
            const p = buildProfile(t)
            saveProfile(p); setProfile(p); trainRef.current = null; setTraining(null)
            setStatus('Your snap profile is saved. Now test it: try snapping, then talking and clapping.')
          }
        }
      },
      command: (a, n) => !trainRef.current && setCommand(`${n} snap${n > 1 ? 's' : ''} → ${ACTION_LABEL[a]}`),
      problem: (p) => { setError(p); setOn(false) },
    })
    engine.current = e
    void listDevices()
    navigator.mediaDevices?.addEventListener('devicechange', listDevices)
    return () => { e.stop(); navigator.mediaDevices?.removeEventListener('devicechange', listDevices) }
  }, [])

  async function start() {
    setError(null); setStarting(true)
    try {
      await engine.current!.start()
      setOn(engine.current!.running)
      void listDevices()
    } catch (e) { setError(micError(e)); setOn(false) }
    setStarting(false)
  }
  const stop = () => { engine.current?.stop(); setOn(false); setLevel(0); trainRef.current = null; setTraining(null) }

  async function measure() {
    setError(null); setStatus('Measuring room noise… stay quiet for 3 seconds.')
    try {
      const floor = await engine.current!.calibrate()
      update({ noiseFloor: floor })
      setStatus(`Noise level measured: ${(floor * 1000).toFixed(1)} (lower is quieter).`)
    } catch (e) { setError(micError(e)); setStatus('') }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Microphone and snap testing</h1>
      {error && <ErrorNote error={error} onRetry={start} />}
      <div className="card flex flex-wrap items-center gap-3">
        {on ? <button className="btn" onClick={stop}><MicOff size={16} aria-hidden /> Stop microphone</button>
          : <button className="btn btn-primary" onClick={start} disabled={starting}><Mic size={16} aria-hidden /> {starting ? 'Loading…' : 'Allow and start microphone'}</button>}
        <label className="text-sm">Device{' '}
          <select className="input" value={s.deviceId} onChange={(e) => { update({ deviceId: e.target.value }); if (on) void start() }}>
            <option value="">System default</option>
            {devices.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Microphone ${i + 1}`}</option>)}
          </select>
        </label>
        <div className="min-w-40 flex-1">
          <div role="meter" aria-label="Microphone input level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(1, level * 6) * 100)} className="h-3 overflow-hidden rounded-full bg-black/40">
            <div className="h-full bg-gradient-to-r from-[#3b6cff] to-[#b06bff]" style={{ width: `${Math.min(100, Math.sqrt(level) * 250)}%` }} />
          </div>
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="card space-y-3">
          <h2 className="font-bold">1. Measure the room</h2>
          <button className="btn" disabled={!on} onClick={measure}>Calibrate background noise</button>
          <h2 className="font-bold">2. Teach your snap (recommended)</h2>
          <p className="dim text-sm">Snap {TRAIN} times, about a second apart. Only a few numbers describing the sound are saved, never audio.</p>
          <div className="flex gap-2">
            <button className="btn" disabled={!on || !!training} onClick={() => { trainRef.current = []; setTraining([]); setCommand('') }}>{training ? `Heard ${training.length} of ${TRAIN}` : profile ? 'Teach again' : 'Teach my snap'}</button>
            {profile && !training && <button className="btn" onClick={() => { saveProfile(null); setProfile(null) }}>Forget profile</button>}
          </div>
          <label className="block text-sm">3. Sensitivity: {Math.round(s.sensitivity * 100)}%
            <input type="range" className="w-full" min={0} max={1} step={0.05} value={s.sensitivity} onChange={(e) => update({ sensitivity: Number(e.target.value) })} />
          </label>
          <p className="dim text-xs">Missed snaps: raise it. False triggers: lower it.</p>
          {status && <p role="status" className="text-sm">{status}</p>}
        </div>
        <div className="card">
          <h2 className="font-bold">Command test</h2>
          <p aria-live="polite" className="my-2 text-2xl font-extrabold">{command || (on ? 'Snap now…' : 'Microphone off')}</p>
          <p className="dim text-xs">{(Object.keys(ACTION_LABEL) as SnapAction[]).filter((a) => s.commands[a]).map((a) => `${s.commands[a]} = ${ACTION_LABEL[a]}`).join(' · ')}</p>
          <table className="mt-3 w-full text-left text-sm">
            <caption className="sr-only">Recent sounds</caption>
            <thead className="dim"><tr><th>Heard as</th><th>Confidence</th><th>Model snap score</th></tr></thead>
            <tbody>
              {log.map((d) => (
                <tr key={d.key} className={d.isSnap ? 'font-bold text-emerald-400' : 'dim'}><td>{d.reason}</td><td>{Math.round(d.confidence * 100)}%</td><td>{Math.round(d.scores.snap * 100)}%</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {back && <a className="btn btn-primary" href={`#/present/${back}`}>Continue to presentation</a>}
    </div>
  )
}
