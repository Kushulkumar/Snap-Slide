import { useState } from 'react'
import { DEFAULTS, loadSettings, saveSettings, type Settings, type SnapAction } from '../storage/prefs'
import { wipeEverything } from '../storage/db'
import { ACTION_LABEL } from './Calibrate'

export function SettingsPage() {
  const [s, setS] = useState<Settings>(loadSettings)
  const [msg, setMsg] = useState('')
  const set = (patch: Partial<Settings>) => {
    const next = { ...s, ...patch }
    setS(next); saveSettings(next)
    document.documentElement.dataset.theme = next.theme
  }
  const command = (a: SnapAction, n: number) => {
    const commands = { ...s.commands, [a]: n }
    for (const other of Object.keys(commands) as SnapAction[]) if (other !== a && n && commands[other] === n) commands[other] = 0
    set({ commands })
  }
  const range = (label: string, value: number, min: number, max: number, step: number, unit: string, f: (n: number) => void) => (
    <label className="block text-sm">{label}: {value}{unit}<input type="range" className="w-full" min={min} max={max} step={step} value={value} onChange={(e) => f(Number(e.target.value))} /></label>
  )
  const check = (label: string, checked: boolean, f: (v: boolean) => void) => (
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={checked} onChange={(e) => f(e.target.checked)} /> {label}</label>
  )
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <h1 className="text-2xl font-bold md:col-span-2">Settings</h1>
      <section className="card space-y-3">
        <h2 className="font-bold">Snap commands</h2>
        {(Object.keys(ACTION_LABEL) as SnapAction[]).map((a) => (
          <label key={a} className="flex items-center justify-between text-sm">{ACTION_LABEL[a]}
            <select className="input" value={s.commands[a]} onChange={(e) => command(a, Number(e.target.value))}>
              <option value={0}>Disabled</option>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} snap{n > 1 ? 's' : ''}</option>)}
            </select>
          </label>
        ))}
        <p className="dim text-xs">Each count runs one action. Choosing a count already in use disables the other action.</p>
      </section>
      <section className="card space-y-3">
        <h2 className="font-bold">Detection</h2>
        {range('Sensitivity', Math.round(s.sensitivity * 100), 0, 100, 5, '%', (n) => set({ sensitivity: n / 100 }))}
        {range('Time allowed between snaps', s.gapMs, 300, 1000, 50, ' ms', (n) => set({ gapMs: n }))}
        {range('Cooldown after a command', s.cooldownMs, 200, 2000, 100, ' ms', (n) => set({ cooldownMs: n }))}
        <p className="dim text-xs">A single snap waits for the timing window before acting, so a double snap is not mistaken for two singles.</p>
        <a className="btn" href="#/calibrate">Choose microphone and test</a>
      </section>
      <section className="card space-y-3">
        <h2 className="font-bold">Control methods</h2>
        {check('Finger snaps', s.controls.snap, (v) => set({ controls: { ...s.controls, snap: v } }))}
        {check('Voice commands', s.controls.voice, (v) => set({ controls: { ...s.controls, voice: v } }))}
        {check('Keyboard (Esc always works)', s.controls.keyboard, (v) => set({ controls: { ...s.controls, keyboard: v } }))}
        {check('On-screen mouse buttons', s.controls.mouse, (v) => set({ controls: { ...s.controls, mouse: v } }))}
        {check('Touch swipes', s.controls.touch, (v) => set({ controls: { ...s.controls, touch: v } }))}
      </section>
      <section className="card space-y-3">
        <h2 className="font-bold">Voice</h2>
        <label className="text-sm">Language{' '}
          <select className="input" value={s.voiceLang} onChange={(e) => set({ voiceLang: e.target.value })}>
            <option value="en-IN">English (India)</option><option value="en-US">English (US)</option><option value="en-GB">English (UK)</option>
          </select>
        </label>
        {check('Allow the browser’s cloud speech service', s.allowCloudSpeech, (v) => set({ allowCloudSpeech: v }))}
        <p className="dim text-xs">Needed only if your browser has no on-device model. It sends microphone audio to the browser maker (for example Google or Microsoft). Commands are English. Say “next slide”, “previous slide”, “go to slide five”, “pause presentation”.</p>
      </section>
      <section className="card space-y-3">
        <h2 className="font-bold">Presentation and appearance</h2>
        <label className="text-sm">Theme <select className="input" value={s.theme} onChange={(e) => set({ theme: e.target.value as Settings['theme'] })}><option value="dark">Dark</option><option value="light">Light</option></select></label>
        {range('Target duration (0 = off)', s.targetMinutes, 0, 90, 1, ' min', (n) => set({ targetMinutes: n }))}
        {check('Confirm before exiting', s.confirmExit, (v) => set({ confirmExit: v }))}
      </section>
      <section className="card space-y-3">
        <h2 className="font-bold">Privacy</h2>
        <p className="dim text-xs">Presentations, settings, statistics and your snap profile are stored in this browser only, without encryption.</p>
        <button className="btn !border-red-500/60" onClick={() => { if (confirm('Delete all presentations, settings, statistics and the snap profile?')) wipeEverything().then(() => { setS(DEFAULTS); setMsg('All local data deleted.') }).catch(() => setMsg('Deletion failed. Clear this site’s data in browser settings.')) }}>Delete all my data</button>
        <p role="status" className="text-sm">{msg}</p>
      </section>
    </div>
  )
}
