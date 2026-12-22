import { renderImage, type RenderedSlide } from './canvas'
import { identify, LIMITS, UserError, type Kind } from './validate'
import { sanitizeSvg } from './svg'

export interface Imported { slides: RenderedSlide[]; warnings: string[] }

export async function converterAvailable(): Promise<boolean> {
  try {
    const r = await fetch('/api/health', { cache: 'no-store' })
    return r.ok && (await r.json()).converter === true
  } catch {
    return false
  }
}

async function convertToPdf(kind: Kind, bytes: Uint8Array): Promise<Uint8Array> {
  const r = await fetch(`/api/convert?type=${kind}`, { method: 'POST', headers: { 'X-Snapslide': '1', 'Content-Type': 'application/octet-stream' }, body: bytes as BodyInit })
  if (!r.ok) throw new UserError((await r.json().catch(() => null))?.error ?? 'Conversion failed.', 'Or export the file as PDF in PowerPoint and upload that.')
  return new Uint8Array(await r.arrayBuffer())
}

export async function importFile(file: File, onProgress: (done: number, total: number) => void): Promise<Imported> {
  if (file.size > LIMITS.fileBytes) throw new UserError(`"${file.name}" is larger than ${LIMITS.fileBytes / 1048576} MB.`, 'Compress or split it.')
  let bytes = new Uint8Array(await file.arrayBuffer())
  let kind = identify(file.name, bytes)
  const warnings: string[] = []
  let pptxNotes: string[] = []
  if (kind === 'pptx' || kind === 'ppt' || kind === 'odp') {
    if (await converterAvailable()) {
      if (kind === 'pptx') {
        // The converter gives faithful layout; notes still come from the original file.
        const { renderPptx } = await import('./pptx')
        pptxNotes = await renderPptx(bytes, () => {}).then((r) => r.slides.map((s) => s.notes), () => [])
      }
      bytes = new Uint8Array(await convertToPdf(kind, bytes))
      kind = identify('converted.pdf', bytes)
      warnings.push('Converted with LibreOffice on this computer. Animations and transitions are not preserved.')
    } else if (kind === 'pptx') {
      const { renderPptx } = await import('./pptx')
      const out = await renderPptx(bytes, onProgress)
      return { slides: out.slides, warnings: [...out.warnings, 'Basic PPTX preview: fonts and layout may differ, and animations are not shown. Check every slide, or install LibreOffice (see README) for better fidelity.'] }
    } else {
      throw new UserError(`${kind.toUpperCase()} files need the local converter (LibreOffice), which is not running.`, 'Install LibreOffice and start with "npm start", or save the file as PPTX or PDF.')
    }
  }
  if (kind === 'pdf') {
    const { renderPdf } = await import('./pdf')
    const slides = await renderPdf(bytes, onProgress)
    pptxNotes.forEach((n, i) => { if (slides[i]) slides[i].notes = n })
    return { slides, warnings }
  }
  const type = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' }[kind as 'png']
  const blob = new Blob([kind === 'svg' ? sanitizeSvg(new TextDecoder().decode(bytes)) : (bytes as BlobPart)], { type })
  const slide = await renderImage(blob)
  onProgress(1, 1)
  return { slides: [slide], warnings }
}
