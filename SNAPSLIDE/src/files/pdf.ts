import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { canvas, finish, MAX_EDGE, type RenderedSlide } from './canvas'
import { LIMITS, UserError } from './validate'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export async function renderPdf(data: Uint8Array, onProgress: (done: number, total: number) => void): Promise<RenderedSlide[]> {
  const base = `${import.meta.env.BASE_URL}pdfjs/`
  const task = pdfjs.getDocument({
    data: data.slice(), // pdf.js takes ownership of the buffer
    cMapUrl: `${base}cmaps/`, cMapPacked: true,
    standardFontDataUrl: `${base}standard_fonts/`,
    wasmUrl: `${base}wasm/`,
    enableXfa: false,
    maxImageSize: LIMITS.imagePixels,
  })
  try {
    const doc = await task.promise
    if (doc.numPages > LIMITS.slides) throw new UserError(`This PDF has more than ${LIMITS.slides} pages.`, 'Split it and upload a part.')
    const out: RenderedSlide[] = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const v1 = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: MAX_EDGE / Math.max(v1.width, v1.height) })
      const { c } = canvas(viewport.width, viewport.height)
      await page.render({ canvas: c, viewport }).promise
      out.push(await finish(c))
      page.cleanup()
      onProgress(n, doc.numPages)
    }
    return out
  } catch (e) {
    if (e instanceof UserError) throw e
    const locked = (e as Error)?.name === 'PasswordException'
    throw new UserError(locked ? 'This PDF is password-protected.' : 'This PDF is damaged or cannot be read.', locked ? 'Save an unlocked copy and upload that.' : 'Re-export the PDF and try again.')
  } finally {
    await task.destroy()
  }
}
