import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { ChevronLeft, ChevronRight, Maximize, Mic, MicOff, Pause, Play, X } from 'lucide-react'
import { getPresentation, savePresentation, type Presentation } from '../storage/db'
import { addStats, loadSettings } from '../storage/prefs'
import { SoundEngine, micError } from '../audio/engine'
import { startVoice, type VoiceCommand } from '../control/voice'
import { useSlideImage } from '../ui/bits'
import { ACTION_LABEL } from './Calibrate'

interface Sync { slide: number; black: boolean; laser: { x: number; y: number } | null }
const channel = (id: string) => new BroadcastChannel(`snapslide-${id}`)

/** The slide, letterboxed, with the laser dot positioned relative to the slide itself. */
function Stage({ p, index, black, laser, onLaser }: { p: Presentation; index: number; black: boolean; laser: Sync['laser']; onLaser?: (l: Sync['laser']) => void }) {
  const meta = p.slides[index]
  const { url, failed } = useSlideImage('full', meta.id)
  useSlideImage('full', p.slides[index + 1]?.id) // warm the next slide
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    onLaser?.({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height })
  }
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center" style={{ containerType: 'size' }}>
      <div className="relative" style={{ aspectRatio: `${meta.w}/${meta.h}`, width: `min(100cqw, 100cqh * ${meta.w / meta.h})` }} onPointerMove={move}>
        {url && <img key={meta.id} src={url} alt={`Slide ${index + 1}`} draggable={false} className="fade-in h-full w-full select-none" />}
        {failed && <p role="alert" className="p-8 text-center">This slide could not be loaded. Re-add it in the editor, or continue to the next one.</p>}
        {laser && <span aria-hidden className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-500 shadow-[0_0_14px_6px_rgba(239,68,68,.6)]" style={{ left: `${laser.x * 100}%`, top: `${laser.y * 100}%` }} />}
      </div>
      {black && <div className="fixed inset-0 bg-black" data-testid="blackout" />}
    </div>
  )
}

export function Audience({ id }: { id: string }) {
  const [p, setP] = useState<Presentation | null>(null)
  const [s, setS] = useState<Sync>({ slide: 0, black: false, laser: null })
  useEffect(() => {
    getPresentation(id).then((x) => setP(x ?? null)).catch(() => {})
    const c = channel(id)
    c.onmessage = (m) => { if (m.data?.type === 'state') setS(m.data.state) }
    c.postMessage({ type: 'hello' })
    return () => c.close()
  }, [id])
  return (
    <div className="fixed inset-0 flex flex-col bg-black text-white" onDoubleClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}>
      {p?.slides.length ? <Stage p={p} index={Math.min(s.slide, p.slides.length - 1)} black={s.black} laser={s.laser} /> : <p className="m-auto">Waiting for the presentation…</p>}
    </div>
  )
}

export function Present({ id }: { id: string }) {
  const settings = useRef(loadSettings()).current
  const [p, setP] = useState<Presentation | null | undefined>(undefined)
  const [started, setStarted] = useState(false)
  const [index, setIndex] = useState(() => { try { return Number(sessionStorage.getItem(`snapslide.pos.${id}`)) || 0 } catch { return 0 } })
  const [paused, setPaused] = useState(false)
  const [black, setBlack] = useState(false)
  const [notes, setNotes] = useState(false)
  const [laserOn, setLaserOn] = useState(false)
  const [laser, setLaser] = useState<Sync['laser']>(null)
  const [asking, setAsking] = useState(false)
  const [ended, setEnded] = useState(false)
  const endedRef = useRef(false)
  endedRef.current = ended
  const [seconds, setSeconds] = useState(0)
  const [mic, setMic] = useState<'off' | 'on' | 'problem'>('off')
  const [micText, setMicText] = useState('')
  const [voiceText, setVoiceText] = useState('')
  const [toast, setToast] = useState('')
  const [chrome, setChrome] = useState(true)
  const [panel, setPanel] = useState(false)
  const engine = useRef<SoundEngine | null>(null)
  const sync = useRef<BroadcastChannel | null>(null)
  const state = useRef<Sync>({ slide: 0, black: false, laser: null })
  const pausedRef = useRef(false)
  pausedRef.current = paused
  const count = p?.slides.length ?? 0
  const i = Math.max(0, Math.min(index, count - 1))

  useEffect(() => {
    getPresentation(id).then((x) => {
      setP(x ?? null)
      if (x) void savePresentation({ ...x, openedAt: Date.now() }).catch(() => {})
    }).catch(() => setP(null))
  }, [id])

  state.current = { slide: i, black: black || ended, laser: laserOn && !ended ? laser : null }
  useEffect(() => {
    const c = channel(id)
    sync.current = c
    c.onmessage = (m) => { if (m.data?.type === 'hello') c.postMessage({ type: 'state', state: state.current }) }
    return () => { c.close(); sync.current = null }
  }, [id])
  useEffect(() => { sync.current?.postMessage({ type: 'state', state: state.current }) }, [i, black, ended, laser, laserOn])
  useEffect(() => { if (count) try { sessionStorage.setItem(`snapslide.pos.${id}`, String(i)) } catch { /* ignore */ } }, [i, id, count])

  // Kept in a ref so rapid commands see the latest position and stats are counted once.
  const indexRef = useRef(i)
  indexRef.current = i
  const go = useCallback((to: number) => {
    const next = Math.max(0, Math.min(count - 1, to))
    if (!count || next === indexRef.current) return
    indexRef.current = next
    addStats({ navCommands: 1, slidesPresented: 1 })
    setBlack(false)
    setIndex(next)
  }, [count])
  const step = useCallback((d: number) => go(indexRef.current + d), [go])

  const leave = useCallback(() => {
    try { sessionStorage.removeItem(`snapslide.pos.${id}`) } catch { /* ignore */ }
    location.hash = '#/dashboard'
  }, [id])

  const requestExit = useCallback(() => {
    if (loadSettings().confirmExit) setAsking(true)
    else location.hash = '#/dashboard'
  }, [])

  const begin = useCallback((fullscreen: boolean) => {
    setStarted(true)
    addStats({ sessions: 1, slidesPresented: 1 })
    if (fullscreen) document.documentElement.requestFullscreen?.().catch(() => setToast('Fullscreen was blocked. Press F to try again.'))
  }, [])

  // Command handlers live in a ref so the microphone never restarts when the slide changes.
  const handlers = useRef({ step, go, requestExit, begin, started, asking })
  handlers.current = { step, go, requestExit, begin, started, asking }

  useEffect(() => {
    if (!settings.controls.snap || !count || ended) return // the microphone is released once the show ends
    const e = new SoundEngine({
      detection: (d) => { if (!d.isSnap) addStats({ rejected: 1 }) },
      command: (action, n) => {
        const h = handlers.current
        if (!h.started || h.asking || endedRef.current || (pausedRef.current && action !== 'pause' && action !== 'end')) return
        addStats({ snapCommands: 1 })
        setToast(`${n} snap${n > 1 ? 's' : ''}: ${ACTION_LABEL[action]}`)
        if (action === 'next') h.step(1)
        else if (action === 'prev') h.step(-1)
        else if (action === 'pause') setPaused((v) => !v)
        else if (action === 'end') setEnded(true)
        else setBlack((v) => !v)
      },
      problem: (err) => { setMic('problem'); setMicText(`${err.message} ${err.recovery}`) },
    })
    engine.current = e
    e.start().then(() => { if (e.running) { setMic('on'); setMicText('') } }).catch((err) => { const u = micError(err); setMic('problem'); setMicText(`${u.message} ${u.recovery}`) })
    return () => { e.stop(); setMic('off') }
  }, [settings, count, ended])

  useEffect(() => {
    if (!settings.controls.voice || !count) return
    let stop = () => {}, gone = false
    const run = (c: VoiceCommand) => {
      const h = handlers.current
      if (c.type === 'start') { if (!h.started) h.begin(false); return }
      if (!h.started || h.asking || endedRef.current) return
      if (pausedRef.current && c.type !== 'resume' && c.type !== 'exit') return
      setToast(`Voice: ${c.type === 'goto' ? `slide ${c.slide}` : c.type}`)
      if (c.type === 'next') h.step(1)
      else if (c.type === 'prev') h.step(-1)
      else if (c.type === 'first') h.go(0)
      else if (c.type === 'last') h.go(count - 1)
      else if (c.type === 'goto') h.go(c.slide - 1)
      else if (c.type === 'pause') setPaused(true)
      else if (c.type === 'resume') setPaused(false)
      else if (c.type === 'black') setBlack((v) => !v)
      else h.requestExit()
    }
    startVoice(settings.voiceLang, settings.allowCloudSpeech, run, setVoiceText).then((s) => { if (gone) s(); else stop = s })
    return () => { gone = true; stop() }
  }, [settings, count])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (ended) {
        e.preventDefault()
        if (e.key === 'Escape' || e.key === 'Enter') leave()
        else if (['ArrowLeft', 'PageUp', 'Backspace'].includes(e.key)) setEnded(false) // ended by mistake
        return
      }
      if (e.key === 'Escape') { e.preventDefault(); if (asking) setAsking(false); else requestExit(); return }
      if (asking || e.ctrlKey || e.metaKey || e.altKey) return
      if (!started) return
      // Let focused buttons handle Space and Enter themselves.
      if (e.key === ' ' && (e.target as HTMLElement).closest('button, a')) return
      const k = e.key.toLowerCase()
      if (k === 'f') document.documentElement.requestFullscreen?.().catch(() => {})
      if (!settings.controls.keyboard) return
      if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); step(1) }
      else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); step(-1) }
      else if (e.key === 'Home') go(0)
      else if (e.key === 'End') go(count - 1)
      else if (k === 'b') setBlack((v) => !v)
      else if (k === 'p') setPaused((v) => !v)
      else if (k === 'n') setNotes((v) => !v)
      else if (k === 'l') setLaserOn((v) => !v)
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [asking, started, ended, settings, step, go, count, requestExit, leave])

  // The browser's own Escape leaves fullscreen without sending a key press.
  useEffect(() => {
    const on = () => { if (!document.fullscreenElement && handlers.current.started && !endedRef.current) handlers.current.requestExit() }
    document.addEventListener('fullscreenchange', on)
    return () => { document.removeEventListener('fullscreenchange', on); if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}) }
  }, [])

  useEffect(() => {
    if (!started || paused || ended) return
    const t = setInterval(() => { setSeconds((s) => s + 1); addStats({ seconds: 1 }) }, 1000)
    return () => clearInterval(t)
  }, [started, paused, ended])
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 1800); return () => clearTimeout(t) }, [toast])
  const idle = useRef<ReturnType<typeof setTimeout>>(undefined)
  const wake = () => { setChrome(true); clearTimeout(idle.current); idle.current = setTimeout(() => setChrome(false), 2500) }
  useEffect(() => { wake(); if (ended) setChrome(false); return () => clearTimeout(idle.current) }, [started, ended])

  const swipe = useRef<number | null>(null)
  const down = (e: PointerEvent) => { if (e.pointerType === 'touch') swipe.current = e.clientX }
  const up = (e: PointerEvent) => {
    const from = swipe.current
    swipe.current = null
    if (from === null || !settings.controls.touch || !started) return
    const dx = e.clientX - from
    if (Math.abs(dx) > 60) step(dx < 0 ? 1 : -1)
  }

  if (p === undefined) return <p className="p-10">Loading…</p>
  if (!p || !count) return <div className="p-10 text-center"><p className="mb-4">This presentation is missing or has no slides.</p><a className="btn btn-primary" href="#/dashboard">Back to dashboard</a></div>

  const left = settings.targetMinutes * 60 - seconds
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  const timeColor = settings.targetMinutes ? (left <= 0 ? 'text-red-400' : left <= 120 ? 'text-amber-300' : '') : ''
  const controls = settings.controls.mouse

  return (
    <div className={`fixed inset-0 flex flex-col overflow-hidden bg-black text-white ${!chrome && !laserOn && started ? 'cursor-none' : ''}`} onPointerMove={wake} onPointerDown={down} onPointerUp={up} style={{ touchAction: 'pan-y pinch-zoom' }}>
      <Stage p={p} index={i} black={black} laser={laserOn ? laser : null} onLaser={laserOn ? setLaser : undefined} />
      {notes && <div className="z-20 max-h-[25vh] overflow-auto border-t border-white/20 bg-neutral-900 p-4 text-lg whitespace-pre-wrap">{p.slides[i].notes || 'No notes for this slide.'}</div>}

      {/* Small status, always visible */}
      <div className="pointer-events-none fixed right-3 bottom-2 z-30 flex items-center gap-2 text-xs opacity-70" role="status">
        {paused && <strong className="rounded bg-amber-400 px-2 text-black">PAUSED</strong>}
        {settings.controls.snap && (mic === 'on' ? <><Mic size={14} className="text-emerald-400" aria-hidden /> Snap ready</> : <><MicOff size={14} className="text-red-400" aria-hidden /> {mic === 'problem' ? 'Snap unavailable' : 'Starting mic'}</>)}
      </div>
      <div aria-live="polite" className="pointer-events-none fixed top-4 left-1/2 z-30 -translate-x-1/2">{toast && <span className="rounded-full bg-white/15 px-4 py-1 text-sm backdrop-blur">{toast}</span>}</div>

      {controls && (
        <div className={`fixed bottom-7 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-2xl bg-neutral-900/90 p-2 whitespace-nowrap transition-opacity focus-within:opacity-100 ${chrome ? '' : 'opacity-0'}`}>
          <button className="btn !border-0 !bg-transparent" onClick={() => step(-1)} disabled={i === 0} aria-label="Previous slide"><ChevronLeft size={18} /></button>
          <button className="btn !border-0 !bg-transparent" onClick={() => setPanel(!panel)} aria-expanded={panel} aria-label="Slide navigation">Slide {i + 1} / {count}</button>
          <button className="btn !border-0 !bg-transparent" onClick={() => step(1)} disabled={i === count - 1} aria-label="Next slide"><ChevronRight size={18} /></button>
          <span className={`px-2 tabular-nums ${timeColor}`} aria-label="Elapsed time">{time}</span>
          <button className="btn !border-0 !bg-transparent" onClick={() => setPaused(!paused)} aria-label={paused ? 'Resume' : 'Pause'}>{paused ? <Play size={16} /> : <Pause size={16} />}</button>
          <button className="btn !border-0 !bg-transparent" onClick={() => setNotes(!notes)} aria-pressed={notes}>Notes</button>
          <button className="btn !border-0 !bg-transparent" onClick={() => setBlack(!black)} aria-pressed={black}>Black</button>
          <button className="btn !border-0 !bg-transparent" onClick={() => setLaserOn(!laserOn)} aria-pressed={laserOn}>Laser</button>
          <button className="btn !border-0 !bg-transparent max-sm:!hidden" onClick={() => window.open(`#/audience/${id}`, 'snapslide-audience', 'width=1000,height=600')}>Audience window</button>
          <button className="btn !border-0 !bg-transparent" onClick={() => document.documentElement.requestFullscreen?.().catch(() => setToast('Fullscreen is not available here.'))} aria-label="Fullscreen"><Maximize size={16} /></button>
          <button className="btn !border-0 !bg-transparent" onClick={requestExit} aria-label="Exit presentation"><X size={16} /></button>
        </div>
      )}
      <div className="fixed bottom-0 left-0 z-20 h-1 bg-gradient-to-r from-[#3b6cff] to-[#a06bff]" role="progressbar" aria-label="Progress" aria-valuemin={1} aria-valuemax={count} aria-valuenow={i + 1} style={{ width: `${((i + 1) / count) * 100}%` }} />
      {panel && (
        <nav aria-label="Slides" className="fixed inset-x-0 bottom-24 z-30 flex gap-2 overflow-x-auto bg-neutral-900/95 p-3">
          {p.slides.map((s, n) => <button key={s.id} className={`btn shrink-0 !text-white ${n === i ? 'btn-primary' : '!bg-neutral-800'}`} onClick={() => { go(n); setPanel(false) }}>{n + 1}</button>)}
        </nav>
      )}

      {ended && (
        <div className={`fixed inset-0 z-[60] flex items-end justify-center gap-6 bg-black p-6 ${chrome ? '' : 'cursor-none'}`} data-testid="ended">
          {/* Plain black for the audience; the ways out appear only when the mouse moves. */}
          <div className={`flex gap-6 text-sm text-neutral-500 transition-opacity focus-within:opacity-100 ${chrome ? '' : 'opacity-0'}`}>
            <button onClick={() => setEnded(false)}>Back to slides (←)</button>
            <button onClick={leave}>Close presentation (Esc)</button>
          </div>
        </div>
      )}
      {!started && (
        <div className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-black/85 p-6 text-center">
          <h1 className="text-3xl font-bold">{p.name}</h1>
          <p>{count} slides{i > 0 && ` · resuming at slide ${i + 1}`}</p>
          {settings.controls.snap && <p className="max-w-md text-sm opacity-80">{mic === 'problem' ? micText : mic === 'on' ? 'Microphone active. Snap detection ready.' : 'Starting microphone…'}</p>}
          {voiceText && <p className="max-w-md text-sm opacity-80">{voiceText}</p>}
          <button autoFocus className="btn btn-primary !px-8 !py-3 !text-lg" onClick={() => begin(true)}>Start presentation</button>
          <div className="flex gap-4 text-sm underline">
            {i > 0 && <button onClick={() => setIndex(0)}>Start from slide 1</button>}
            <a href={`#/calibrate/${id}`}>Test microphone and commands</a>
            <a href="#/dashboard">Cancel</a>
          </div>
          <p className="text-xs opacity-60">Arrows move · B black · P pause · N notes · L laser · F fullscreen · Esc exit</p>
        </div>
      )}
      {asking && (
        <div role="alertdialog" aria-modal="true" aria-label="Exit presentation?" className="fixed inset-0 z-50 flex items-center justify-center bg-black/80">
          <div className="rounded-2xl bg-neutral-900 p-6 text-center">
            <p className="mb-4 text-lg font-semibold">Exit the presentation?</p>
            <div className="flex gap-3">
              <button autoFocus className="btn !bg-neutral-800" onClick={() => { setAsking(false); if (started) document.documentElement.requestFullscreen?.().catch(() => {}) }}>Keep presenting</button>
              <button className="btn btn-primary" onClick={leave}>Exit</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
