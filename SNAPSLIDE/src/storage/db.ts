import type { RenderedSlide } from '../files/canvas'

export interface SlideMeta { id: string; notes: string; w: number; h: number }
export interface Presentation { id: string; name: string; createdAt: number; openedAt: number; slides: SlideMeta[] }

let dbp: Promise<IDBDatabase> | null = null
function open() {
  dbp ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('snapslide', 1)
    r.onupgradeneeded = () => {
      r.result.createObjectStore('presentations', { keyPath: 'id' })
      r.result.createObjectStore('full')
      r.result.createObjectStore('thumb')
    }
    r.onsuccess = () => {
      r.result.onversionchange = () => { r.result.close(); dbp = null }
      resolve(r.result)
    }
    r.onerror = () => reject(r.error)
  })
  return dbp
}
const done = (t: IDBTransaction) => new Promise<void>((res, rej) => { t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error) })
const req = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })

export const listPresentations = async (): Promise<Presentation[]> =>
  ((await req((await open()).transaction('presentations').objectStore('presentations').getAll())) as Presentation[]).sort((a, b) => b.openedAt - a.openedAt)
export const getPresentation = async (id: string) =>
  (await req((await open()).transaction('presentations').objectStore('presentations').get(id))) as Presentation | undefined
export const getImage = async (store: 'full' | 'thumb', id: string) =>
  (await req((await open()).transaction(store).objectStore(store).get(id))) as Blob | undefined

export async function savePresentation(p: Presentation, added: { id: string; slide: RenderedSlide }[] = [], removed: string[] = []) {
  const t = (await open()).transaction(['presentations', 'full', 'thumb'], 'readwrite')
  for (const { id, slide } of added) { t.objectStore('full').put(slide.full, id); t.objectStore('thumb').put(slide.thumb, id) }
  for (const id of removed) { t.objectStore('full').delete(id); t.objectStore('thumb').delete(id) }
  t.objectStore('presentations').put(p)
  await done(t)
}
export async function deletePresentation(p: Presentation) {
  const t = (await open()).transaction(['presentations', 'full', 'thumb'], 'readwrite')
  for (const s of p.slides) { t.objectStore('full').delete(s.id); t.objectStore('thumb').delete(s.id) }
  t.objectStore('presentations').delete(p.id)
  await done(t)
}
export async function wipeEverything() {
  const t = (await open()).transaction(['presentations', 'full', 'thumb'], 'readwrite')
  for (const s of ['presentations', 'full', 'thumb']) t.objectStore(s).clear()
  await done(t)
  try { localStorage.clear(); sessionStorage.clear() } catch { /* storage blocked */ }
}
