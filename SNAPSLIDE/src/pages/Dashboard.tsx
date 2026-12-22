import { useCallback, useEffect, useState } from 'react'
import { Pencil, Play, Plus, Trash2 } from 'lucide-react'
import { deletePresentation, listPresentations, type Presentation } from '../storage/db'
import { loadStats } from '../storage/prefs'
import { asUserError, ErrorNote, Thumb } from '../ui/bits'
import type { UserError } from '../files/validate'

export function Dashboard() {
  const [list, setList] = useState<Presentation[] | null>(null)
  const [error, setError] = useState<UserError | null>(null)
  const load = useCallback(() => { listPresentations().then(setList).catch((e) => setError(asUserError(e))) }, [])
  useEffect(load, [load])
  const s = loadStats()
  const mins = Math.floor(s.seconds / 60)
  return (
    <div className="space-y-6">
      <div className="flex items-center"><h1 className="text-2xl font-bold">Your presentations</h1><a href="#/edit" className="btn btn-primary ml-auto"><Plus size={16} aria-hidden /> Upload new</a></div>
      {error && <ErrorNote error={error} onRetry={() => { setError(null); load() }} />}
      {list?.length === 0 && <p className="card dim">Nothing here yet. Upload a presentation to begin.</p>}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {list?.map((p) => (
          <li key={p.id} className="card space-y-3">
            <Thumb id={p.slides[0]?.id} alt="" />
            <div><h2 className="truncate font-semibold">{p.name}</h2><p className="dim text-xs">{p.slides.length} slides · opened {new Date(p.openedAt).toLocaleString()}</p></div>
            <div className="flex gap-2">
              <a className="btn btn-primary" href={`#/present/${p.id}`}><Play size={15} aria-hidden /> Present</a>
              <a className="btn" href={`#/edit/${p.id}`}><Pencil size={15} aria-hidden /> Edit</a>
              <button className="btn ml-auto" aria-label={`Delete ${p.name}`} onClick={() => { if (confirm(`Delete "${p.name}" from this browser?`)) deletePresentation(p).then(load).catch((e) => setError(asUserError(e))) }}><Trash2 size={15} aria-hidden /></button>
            </div>
          </li>
        ))}
      </ul>
      <section aria-labelledby="st">
        <h2 id="st" className="mb-3 text-lg font-bold">Statistics (this device only)</h2>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[['Presentations saved', list?.length ?? 0], ['Sessions presented', s.sessions], ['Slides presented', s.slidesPresented], ['Time presenting', `${mins} min`], ['Snap commands', s.snapCommands], ['Rejected sounds', s.rejected], ['Navigation commands', s.navCommands]].map(([k, v]) => (
            <div key={k} className="card"><dt className="dim text-xs">{k}</dt><dd className="text-2xl font-bold">{v}</dd></div>
          ))}
        </dl>
      </section>
      <p className="dim text-sm">Formats: PPTX, PDF, PNG, JPG, WEBP, SVG. PPT and ODP through the local LibreOffice converter.</p>
    </div>
  )
}
