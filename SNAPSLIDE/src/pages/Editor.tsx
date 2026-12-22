import { useEffect, useRef, useState, type DragEvent } from 'react'
import { ArrowLeft, ArrowRight, Play, Trash2, Upload } from 'lucide-react'
import { getPresentation, savePresentation, type Presentation } from '../storage/db'
import { importFile } from '../files/import'
import { LIMITS, UserError } from '../files/validate'
import { asUserError, ErrorNote, Thumb } from '../ui/bits'
import type { RenderedSlide } from '../files/canvas'

export function Editor({ id }: { id: string }) {
  const [p, setP] = useState<Presentation | null>(null)
  const [busy, setBusy] = useState<{ name: string; done: number; total: number } | null>(null)
  const [errors, setErrors] = useState<UserError[]>([])
  const [warnings, setWarnings] = useState<string[]>([])
  const [over, setOver] = useState(false)
  const drag = useRef<number | null>(null)
  const working = useRef(false)

  useEffect(() => {
    if (id) getPresentation(id).then((x) => (x ? setP(x) : setErrors([new UserError('That presentation no longer exists.', 'Go to the Dashboard or upload it again.')]))).catch((e) => setErrors([asUserError(e)]))
  }, [id])

  const save = (next: Presentation, added: { id: string; slide: RenderedSlide }[] = [], removed: string[] = []) => {
    setP(next)
    savePresentation(next, added, removed).catch((e) => setErrors((x) => [...x, asUserError(e)]))
  }

  async function add(files: File[]) {
    if (working.current || !files.length) return
    working.current = true
    setErrors([]); setWarnings([])
    let current: Presentation = p ?? { id: crypto.randomUUID(), name: files[0].name.replace(/\.[^.]+$/, '').slice(0, 120), createdAt: Date.now(), openedAt: Date.now(), slides: [] }
    for (const file of [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) {
      try {
        setBusy({ name: file.name, done: 0, total: 0 })
        const out = await importFile(file, (done, total) => setBusy({ name: file.name, done, total }))
        if (current.slides.length + out.slides.length > LIMITS.slides) throw new UserError(`A presentation can hold ${LIMITS.slides} slides.`, 'Delete some slides or start a new presentation.')
        const added = out.slides.map((slide) => ({ id: crypto.randomUUID(), slide }))
        current = { ...current, slides: [...current.slides, ...added.map((a) => ({ id: a.id, notes: a.slide.notes, w: a.slide.w, h: a.slide.h }))] }
        await savePresentation(current, added)
        setP(current)
        history.replaceState(null, '', `#/edit/${current.id}`) // so a refresh reopens this presentation
        setWarnings((w) => [...new Set([...w, ...out.warnings])])
      } catch (e) {
        setErrors((x) => [...x, asUserError(e)])
      }
    }
    setBusy(null)
    working.current = false
  }

  function move(from: number, to: number) {
    if (!p || to < 0 || to >= p.slides.length || from === to) return
    const slides = [...p.slides]
    slides.splice(to, 0, ...slides.splice(from, 1))
    save({ ...p, slides })
  }
  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); void add(Array.from(e.dataTransfer.files)) }

  return (
    <div className="space-y-5">
      {!p && <h1 className="text-2xl font-bold">Upload a presentation</h1>}
      {p && (
        <div className="flex flex-wrap items-center gap-3">
          <input className="input text-xl font-bold" aria-label="Presentation name" value={p.name} maxLength={120} disabled={!!busy} onChange={(e) => save({ ...p, name: e.target.value })} />
          <span className="dim text-sm">{p.slides.length} slides</span>
          {p.slides.length > 0 && !busy && <><a className="btn ml-auto" href={`#/calibrate/${p.id}`}>Set up microphone</a><a className="btn btn-primary" href={`#/present/${p.id}`}><Play size={15} aria-hidden /> Present</a></>}
        </div>
      )}
      <label
        onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={drop}
        className={`card flex cursor-pointer flex-col items-center gap-2 !border-2 !border-dashed py-10 text-center focus-within:outline-2 ${over ? '!border-[#6f8cff]' : ''}`}
      >
        <Upload aria-hidden />
        <span className="font-semibold">{p ? 'Add more slides' : 'Drop files here or click to browse'}</span>
        <span className="dim text-sm">PPTX, PDF, PNG, JPG, WEBP, SVG, PPT*, ODP* · up to 100 MB each · *needs LibreOffice</span>
        <input type="file" multiple className="sr-only" data-testid="file-input" disabled={!!busy} accept=".pptx,.ppt,.odp,.pdf,.png,.jpg,.jpeg,.webp,.svg"
          onChange={(e) => { void add(Array.from(e.target.files ?? [])); e.target.value = '' }} />
      </label>
      {busy && (
        <div role="status" className="card">
          <p className="mb-2 text-sm">Processing {busy.name}{busy.total ? ` · slide ${busy.done} of ${busy.total}` : '…'}</p>
          <progress className="w-full" aria-label="Upload progress" max={busy.total || undefined} value={busy.total ? busy.done : undefined} />
        </div>
      )}
      {errors.map((e, i) => <ErrorNote key={i} error={e} />)}
      {warnings.map((w) => <p key={w} className="card !border-amber-500/50 text-sm">{w}</p>)}
      <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {p?.slides.map((s, i) => (
          <li key={s.id} className="card !p-3" draggable={!busy} onDragStart={(e) => { drag.current = i; e.dataTransfer.setData('text/plain', s.id) }}
            onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (drag.current !== null) move(drag.current, i); drag.current = null }}>
            <Thumb id={s.id} alt={`Slide ${i + 1}`} />
            <div className="mt-2 flex items-center gap-1">
              <span className="mr-auto text-sm font-semibold">{i + 1}</span>
              <button className="btn !p-2" disabled={!!busy || i === 0} aria-label={`Move slide ${i + 1} earlier`} onClick={() => move(i, i - 1)}><ArrowLeft size={14} /></button>
              <button className="btn !p-2" disabled={!!busy || i === p.slides.length - 1} aria-label={`Move slide ${i + 1} later`} onClick={() => move(i, i + 1)}><ArrowRight size={14} /></button>
              <button className="btn !p-2" disabled={!!busy} aria-label={`Delete slide ${i + 1}`} onClick={() => save({ ...p, slides: p.slides.filter((x) => x.id !== s.id) }, [], [s.id])}><Trash2 size={14} /></button>
            </div>
            <textarea className="input mt-2 w-full text-xs" rows={2} placeholder="Presenter notes" aria-label={`Notes for slide ${i + 1}`} value={s.notes} disabled={!!busy}
              onChange={(e) => save({ ...p, slides: p.slides.map((x) => (x.id === s.id ? { ...x, notes: e.target.value.slice(0, 5000) } : x)) })} />
          </li>
        ))}
      </ol>
    </div>
  )
}
