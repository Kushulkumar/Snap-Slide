import { LIMITS, UserError } from './validate'

export interface RenderedSlide { full: Blob; thumb: Blob; w: number; h: number; notes: string }
export const MAX_EDGE = 1920

export const toBlob = (c: HTMLCanvasElement, type = 'image/webp', q = 0.92) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new UserError('A slide could not be rendered.', 'Close other tabs to free memory and try again.'))), type, q))

export function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  const ctx = c.getContext('2d')
  if (!ctx) throw new UserError('Your browser cannot draw slides.', 'Use a current version of Chrome or Edge.')
  return { c, ctx }
}

export async function finish(c: HTMLCanvasElement, notes = ''): Promise<RenderedSlide> {
  const t = canvas(320, (320 * c.height) / c.width)
  t.ctx.drawImage(c, 0, 0, t.c.width, t.c.height)
  return { full: await toBlob(c), thumb: await toBlob(t.c, 'image/webp', 0.8), w: c.width, h: c.height, notes }
}

export async function renderImage(blob: Blob): Promise<RenderedSlide> {
  const url = URL.createObjectURL(blob)
  try {
    // <img> never runs scripts or loads external resources, which matters for SVG.
    const img = new Image()
    img.src = url
    await img.decode().catch(() => { throw new UserError('This image is damaged.', 'Open and re-save it, then upload again.') })
    const w = img.naturalWidth || 1600, h = img.naturalHeight || 900
    if (w * h > LIMITS.imagePixels) throw new UserError('This image has too many pixels.', 'Resize it below 50 megapixels.')
    const scale = blob.type === 'image/svg+xml' ? MAX_EDGE / Math.max(w, h) : Math.min(1, MAX_EDGE / Math.max(w, h))
    const { c, ctx } = canvas(w * scale, h * scale)
    ctx.drawImage(img, 0, 0, c.width, c.height)
    return await finish(c)
  } finally {
    URL.revokeObjectURL(url)
  }
}
