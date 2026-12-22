import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { getImage } from '../storage/db'
import { UserError } from '../files/validate'

export const asUserError = (e: unknown) =>
  e instanceof UserError ? e : new UserError((e as Error)?.name === 'QuotaExceededError' ? 'Browser storage is full.' : 'That did not work.', 'Delete old presentations or reload the page, then try again.')

export function ErrorNote({ error, onRetry }: { error: UserError; onRetry?: () => void }) {
  return (
    <div role="alert" className="card flex items-start gap-3 !border-red-500/60">
      <AlertTriangle aria-hidden className="shrink-0 text-red-400" />
      <div><p className="font-semibold">{error.message}</p><p className="dim text-sm">{error.recovery}</p></div>
      {onRetry && <button className="btn ml-auto" onClick={onRetry}>Try again</button>}
    </div>
  )
}

/** Loads a slide image from IndexedDB and releases it when unmounted. */
export function useSlideImage(store: 'full' | 'thumb', id: string | undefined) {
  const [state, setState] = useState<{ id?: string; url?: string; failed?: boolean }>({})
  useEffect(() => {
    let url: string | undefined, gone = false
    if (id) getImage(store, id).then((b) => {
      if (gone) return
      if (b) url = URL.createObjectURL(b)
      setState({ id, url, failed: !b })
    }).catch(() => !gone && setState({ id, failed: true }))
    return () => { gone = true; if (url) URL.revokeObjectURL(url) }
  }, [store, id])
  return state.id === id ? state : {}
}

export function Thumb({ id, alt }: { id?: string; alt: string }) {
  const { url } = useSlideImage('thumb', id)
  return <div className="flex aspect-video items-center justify-center overflow-hidden rounded-lg bg-black/40">{url && <img src={url} alt={alt} className="max-h-full max-w-full" />}</div>
}
