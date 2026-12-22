/**
 * Basic built-in PPTX renderer: text boxes, pictures, simple shapes, tables and speaker notes.
 * It draws to a canvas, so nothing from the file is ever placed in the page's DOM.
 * For faithful layout use the LibreOffice converter (server/server.mjs).
 */
import JSZip from 'jszip'
import { canvas, finish, type RenderedSlide } from './canvas'
import { inspectZip, LIMITS, UserError } from './validate'

const EMU_PT = 12700
type Box = { x: number; y: number; w: number; h: number }
type Rels = Record<string, { target: string; type: string }>

const kids = (el: Element | null | undefined, name?: string): Element[] => (el ? Array.from(el.children).filter((c) => !name || c.localName === name) : [])
const kid = (el: Element | null | undefined, ...path: string[]): Element | null => path.reduce<Element | null>((e, n) => kids(e, n)[0] ?? null, el ?? null)
const all = (el: Element | Document, name: string) => Array.from(el.getElementsByTagNameNS('*', name))
const num = (el: Element | null | undefined, a: string, d = 0) => (el?.getAttribute(a) != null ? Number(el.getAttribute(a)) || 0 : d)

function join(base: string, target: string) {
  const parts = target.startsWith('/') ? [] : base.split('/').slice(0, -1)
  for (const p of target.split('/')) if (p === '..') parts.pop(); else if (p && p !== '.') parts.push(p)
  return parts.join('/')
}

/** Decompresses one entry, stopping if it inflates past the limit whatever the header claimed. */
function inflate(zip: JSZip, path: string): Promise<Uint8Array | null> {
  const f = zip.file(path)
  if (!f) return Promise.resolve(null)
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = []
    let size = 0
    const s = (f as unknown as { internalStream(t: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array> }).internalStream('uint8array')
    s.on('data', (d) => {
      size += d.length
      if (size > LIMITS.zipEntryBytes) { s.pause(); reject(new UserError('This file expands to an unsafe size.', 'Export it as PDF.')) }
      else chunks.push(d)
    })
      .on('error', reject)
      .on('end', () => {
        const out = new Uint8Array(size)
        let at = 0
        for (const c of chunks) { out.set(c, at); at += c.length }
        resolve(out)
      })
      .resume()
  })
}

async function xml(zip: JSZip, path: string): Promise<Document | null> {
  const bytes = await inflate(zip, path)
  if (!bytes) return null
  const text = new TextDecoder().decode(bytes)
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new UserError('This file contains unsafe XML.', 'Do not trust this file.')
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) throw new UserError('This presentation is damaged.', 'Re-save it in PowerPoint and upload again.')
  return doc
}

async function rels(zip: JSZip, part: string): Promise<Rels> {
  const i = part.lastIndexOf('/')
  const doc = await xml(zip, `${part.slice(0, i)}/_rels/${part.slice(i + 1)}.rels`)
  const out: Rels = {}
  for (const r of doc ? all(doc, 'Relationship') : [])
    if (r.getAttribute('TargetMode') !== 'External')
      out[r.getAttribute('Id') ?? ''] = { target: join(part, r.getAttribute('Target') ?? ''), type: (r.getAttribute('Type') ?? '').split('/').pop() ?? '' }
  return out
}
const relOfType = (r: Rels, type: string) => Object.values(r).find((x) => x.type === type)?.target

function color(fill: Element | null, theme: Record<string, string>): string | null {
  const c = fill?.firstElementChild
  if (!c) return null
  let hex: string | undefined
  if (c.localName === 'srgbClr') hex = c.getAttribute('val') ?? undefined
  else if (c.localName === 'schemeClr') {
    const map: Record<string, string> = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' }
    const v = c.getAttribute('val') ?? ''
    hex = theme[map[v] ?? v]
  } else if (c.localName === 'sysClr') hex = c.getAttribute('lastClr') ?? undefined
  if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return null
  const mod = num(kid(c, 'lumMod'), 'val', 100000) / 100000, off = num(kid(c, 'lumOff'), 'val', 0) / 100000
  const rgb = [0, 2, 4].map((i) => Math.min(255, Math.round(parseInt(hex!.slice(i, i + 2), 16) * mod + 255 * off)))
  return `rgb(${rgb.join(',')})`
}

function xfrmBox(x: Element | null): Box | null {
  const off = kid(x, 'off'), ext = kid(x, 'ext')
  return off && ext ? { x: num(off, 'x'), y: num(off, 'y'), w: num(ext, 'cx'), h: num(ext, 'cy') } : null
}

const phOf = (sp: Element) => kid(sp, 'nvSpPr', 'nvPr', 'ph') ?? kid(sp, 'nvPicPr', 'nvPr', 'ph')
function inherited(ph: Element, docs: (Document | null)[]): Element[] {
  const type = ph.getAttribute('type') ?? 'body', idx = ph.getAttribute('idx')
  const norm = (t: string) => (t === 'ctrTitle' ? 'title' : t === 'subTitle' || t === 'obj' ? 'body' : t)
  return docs.flatMap((d) => {
    if (!d) return []
    const candidates = all(d, 'sp').filter((s) => phOf(s))
    const hit = candidates.find((s) => idx && phOf(s)!.getAttribute('idx') === idx) ?? candidates.find((s) => norm(phOf(s)!.getAttribute('type') ?? 'body') === norm(type))
    return hit ? [hit] : []
  })
}

interface TextStyle { size: number; color: string; bold: boolean; align: string; bullet: boolean }
function drawText(ctx: CanvasRenderingContext2D, body: Element, box: Box, style: TextStyle, anchor: string, ptPx: number, theme: Record<string, string>) {
  const pad = 7 * ptPx
  const width = box.w - pad * 2
  const layout = (shrink: number) => {
    const lines: { words: { t: string; font: string; color: string; w: number }[]; h: number; align: string; indent: number }[] = []
    for (const p of kids(body, 'p')) {
      const pPr = kid(p, 'pPr')
      const align = pPr?.getAttribute('algn') ?? style.align
      const level = num(pPr, 'lvl')
      const indent = level * 24 * ptPx
      const bullet = !kid(pPr, 'buNone') && (style.bullet || !!kid(pPr, 'buChar') || !!kid(pPr, 'buAutoNum'))
      let line = { words: [] as { t: string; font: string; color: string; w: number }[], h: 0, align, indent }
      let used = 0, first = true, base = style.size * shrink * ptPx
      const flush = () => { if (!line.h) line.h = base * 1.2; lines.push(line); line = { words: [], h: 0, align, indent }; used = 0 }
      for (const r of kids(p)) {
        if (r.localName === 'br') { flush(); continue }
        if (r.localName !== 'r' && r.localName !== 'fld') continue
        const rPr = kid(r, 'rPr')
        const size = (rPr?.getAttribute('sz') ? num(rPr, 'sz') / 100 : style.size) * shrink * ptPx
        base = size
        const bold = rPr?.getAttribute('b') != null ? rPr.getAttribute('b') === '1' : style.bold
        const font = `${rPr?.getAttribute('i') === '1' ? 'italic ' : ''}${bold ? '700 ' : '400 '}${size}px Calibri, Carlito, "Segoe UI", sans-serif`
        const fill = color(kid(rPr, 'solidFill'), theme) ?? style.color
        ctx.font = font
        let text = kid(r, 't')?.textContent ?? ''
        if (first && bullet && text) { text = `• ${text}`; first = false }
        for (const word of text.split(/(\s+)/)) {
          if (!word) continue
          const w = ctx.measureText(word).width
          if (used + w > width - indent && line.words.length && word.trim()) flush()
          line.words.push({ t: word, font, color: fill, w })
          line.h = Math.max(line.h, size * 1.2)
          used += w
        }
      }
      flush()
    }
    return { lines, height: lines.reduce((a, l) => a + l.h, 0) }
  }
  let shrink = 1, fit = layout(shrink)
  while (fit.height > box.h - pad && shrink > 0.55) fit = layout((shrink -= 0.05))
  let y = box.y + (anchor === 'ctr' ? (box.h - fit.height) / 2 : anchor === 'b' ? box.h - fit.height - pad / 2 : pad / 2)
  ctx.textBaseline = 'alphabetic'
  for (const l of fit.lines) {
    const total = l.words.reduce((a, w) => a + w.w, 0)
    let x = box.x + pad + l.indent + (l.align === 'ctr' ? (width - l.indent - total) / 2 : l.align === 'r' ? width - l.indent - total : 0)
    for (const w of l.words) { ctx.font = w.font; ctx.fillStyle = w.color; ctx.fillText(w.t, x, y + l.h * 0.8); x += w.w }
    y += l.h
  }
}

export async function renderPptx(data: Uint8Array, onProgress: (done: number, total: number) => void): Promise<{ slides: RenderedSlide[]; warnings: string[] }> {
  inspectZip(data)
  const zip = await JSZip.loadAsync(data)
  const main = 'ppt/presentation.xml'
  const pres = await xml(zip, main)
  if (!pres) throw new UserError('This is not a PowerPoint presentation.', 'Choose a .pptx file.')
  const presRels = await rels(zip, main)
  const size = all(pres, 'sldSz')[0]
  const sw = num(size, 'cx', 12192000), sh = num(size, 'cy', 6858000)
  if (!(sw > 0 && sh > 0 && sw / sh < 10 && sh / sw < 10)) throw new UserError('This presentation has an invalid page size.', 'Re-save it and try again.')
  const paths = all(pres, 'sldId').map((s) => presRels[s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? '']?.target).filter(Boolean) as string[]
  if (!paths.length) throw new UserError('No slides were found.', 'Re-save the presentation and try again.')
  if (paths.length > LIMITS.slides) throw new UserError(`More than ${LIMITS.slides} slides.`, 'Split the presentation.')
  const width = 1920, height = Math.round((width * sh) / sw), k = width / sw, ptPx = EMU_PT * k
  const warnings = new Set<string>()
  const slides: RenderedSlide[] = []
  for (const [i, path] of paths.entries()) {
    const slide = await xml(zip, path)
    if (!slide) throw new UserError('This presentation is missing a slide.', 'Re-save it in PowerPoint and upload again.')
    if (slide.documentElement.getAttribute('show') === '0') { warnings.add('Hidden slides were skipped.'); continue }
    const sRels = await rels(zip, path)
    const layoutPath = relOfType(sRels, 'slideLayout')
    const layout = layoutPath ? await xml(zip, layoutPath) : null
    const lRels = layoutPath ? await rels(zip, layoutPath) : {}
    const masterPath = relOfType(lRels, 'slideMaster')
    const master = masterPath ? await xml(zip, masterPath) : null
    const themePath = masterPath ? relOfType(await rels(zip, masterPath), 'theme') : undefined
    const themeDoc = themePath ? await xml(zip, themePath) : null
    const theme: Record<string, string> = {}
    for (const c of kids(themeDoc ? all(themeDoc, 'clrScheme')[0] : null)) {
      const v = c.firstElementChild
      theme[c.localName] = v?.getAttribute('val') && v.localName === 'srgbClr' ? v.getAttribute('val')! : (v?.getAttribute('lastClr') ?? '000000')
    }
    const { c, ctx } = canvas(width, height)
    const bg = [slide, layout, master].map((d) => (d ? color(kid(all(d, 'bg')[0], 'bgPr', 'solidFill'), theme) : null)).find(Boolean)
    ctx.fillStyle = bg ?? '#ffffff'
    ctx.fillRect(0, 0, width, height)
    const rgb = (ctx.fillStyle as string).match(/[0-9a-f]{2}/gi)!.map((h) => parseInt(h, 16))
    const ink = rgb[0] * 0.3 + rgb[1] * 0.6 + rgb[2] * 0.1 < 120 ? '#ffffff' : '#111111'

    const draw = async (tree: Element | null, map: (b: Box) => Box, depth: number): Promise<void> => {
      if (depth > 8) return
      for (const el of kids(tree)) {
        const ph = phOf(el)
        const parents = ph ? inherited(ph, [layout, master]) : []
        const raw = xfrmBox(kid(el, 'spPr', 'xfrm') ?? kid(el, 'grpSpPr', 'xfrm') ?? kid(el, 'xfrm')) ?? parents.map((p) => xfrmBox(kid(p, 'spPr', 'xfrm'))).find(Boolean) ?? null
        if (el.localName === 'grpSp') {
          const x = kid(el, 'grpSpPr', 'xfrm')
          const off = kid(x, 'chOff'), ext = kid(x, 'chExt')
          if (raw && off && ext) {
            const fx = raw.w / (num(ext, 'cx') || 1), fy = raw.h / (num(ext, 'cy') || 1)
            await draw(el, (b) => map({ x: raw.x + (b.x - num(off, 'x')) * fx, y: raw.y + (b.y - num(off, 'y')) * fy, w: b.w * fx, h: b.h * fy }), depth + 1)
          } else await draw(el, map, depth + 1)
          continue
        }
        if (!raw) continue
        const e = map(raw), box = { x: e.x * k, y: e.y * k, w: e.w * k, h: e.h * k }
        const spPr = kid(el, 'spPr')
        if (el.localName === 'sp') {
          const fill = color(kid(spPr, 'solidFill'), theme), stroke = color(kid(spPr, 'ln', 'solidFill'), theme)
          const geom = kid(spPr, 'prstGeom')?.getAttribute('prst')
          ctx.beginPath()
          if (geom === 'ellipse') ctx.ellipse(box.x + box.w / 2, box.y + box.h / 2, box.w / 2, box.h / 2, 0, 0, Math.PI * 2)
          else if (geom === 'roundRect') ctx.roundRect(box.x, box.y, box.w, box.h, Math.min(box.w, box.h) * 0.12)
          else ctx.rect(box.x, box.y, box.w, box.h)
          if (fill) { ctx.fillStyle = fill; ctx.fill() }
          if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = Math.max(1, num(kid(spPr, 'ln'), 'w', 9525) * k); ctx.stroke() }
          const body = kid(el, 'txBody')
          if (body) {
            const type = ph?.getAttribute('type') ?? (ph ? 'body' : '')
            const title = type === 'title' || type === 'ctrTitle'
            const defaults = parents.map((p) => kid(p, 'txBody', 'lstStyle', 'lvl1pPr'))
            const masterStyle = master ? kid(all(master, 'txStyles')[0], title ? 'titleStyle' : ph ? 'bodyStyle' : 'otherStyle', 'lvl1pPr') : null
            const chain = [...defaults, masterStyle].filter(Boolean) as Element[]
            const sz = chain.map((s) => num(kid(s, 'defRPr'), 'sz') / 100).find((v) => v > 0)
            const clr = chain.map((s) => color(kid(s, 'defRPr', 'solidFill'), theme)).find(Boolean)
            const algn = chain.map((s) => s.getAttribute('algn')).find(Boolean)
            const anchor = [el, ...parents].map((p) => kid(p, 'txBody', 'bodyPr')?.getAttribute('anchor')).find(Boolean) ?? 't'
            drawText(ctx, body, box, { size: sz ?? (title ? 40 : 18), color: fill ? (clr ?? '#111111') : (clr ?? ink), bold: false, align: algn ?? 'l', bullet: type === 'body' }, anchor, ptPx, theme)
          }
        } else if (el.localName === 'pic') {
          const id = kid(el, 'blipFill', 'blip')?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed')
          const target = id ? sRels[id]?.target : undefined
          const bytes = target ? await inflate(zip, target) : null
          try {
            const bmp = await createImageBitmap(new Blob([bytes as BlobPart]))
            const src = kid(el, 'blipFill', 'srcRect')
            const l = num(src, 'l') / 1e5, t = num(src, 't') / 1e5, r = num(src, 'r') / 1e5, b = num(src, 'b') / 1e5
            if (bmp.width * bmp.height <= LIMITS.imagePixels) ctx.drawImage(bmp, l * bmp.width, t * bmp.height, (1 - l - r) * bmp.width, (1 - t - b) * bmp.height, box.x, box.y, box.w, box.h)
            bmp.close()
          } catch {
            warnings.add('Some pictures use a format the built-in renderer cannot draw (for example EMF, WMF or SVG).')
          }
        } else if (el.localName === 'graphicFrame') {
          const tbl = all(el, 'tbl')[0]
          if (tbl) {
            const cols = kids(kid(tbl, 'tblGrid'), 'gridCol').map((g) => num(g, 'w'))
            const sum = cols.reduce((a, b) => a + b, 0) || 1
            const rows = kids(tbl, 'tr')
            const rh = box.h / (rows.length || 1)
            rows.forEach((tr, ri) => {
              let x = box.x
              kids(tr, 'tc').forEach((tc, ci) => {
                const cell = { x, y: box.y + ri * rh, w: ((cols[ci] ?? 0) / sum) * box.w, h: rh }
                const fill = color(kid(tc, 'tcPr', 'solidFill'), theme)
                if (fill) { ctx.fillStyle = fill; ctx.fillRect(cell.x, cell.y, cell.w, cell.h) }
                ctx.strokeStyle = '#999'; ctx.lineWidth = 1; ctx.strokeRect(cell.x, cell.y, cell.w, cell.h)
                const body = kid(tc, 'txBody')
                if (body) drawText(ctx, body, cell, { size: 16, color: fill ? '#111111' : ink, bold: ri === 0, align: 'l', bullet: false }, 'ctr', ptPx, theme)
                x += cell.w
              })
            })
          } else {
            warnings.add('Charts and SmartArt are not drawn by the built-in renderer.')
            ctx.strokeStyle = '#888'; ctx.strokeRect(box.x, box.y, box.w, box.h)
            ctx.fillStyle = '#888'; ctx.font = '28px sans-serif'; ctx.fillText('[chart or diagram not shown]', box.x + 12, box.y + 36)
          }
        }
      }
    }
    // Decorative (non-placeholder) content from master and layout first.
    for (const d of [master, layout]) {
      const tree = d ? all(d, 'spTree')[0] : null
      if (!tree || (d === master && slide.documentElement.getAttribute('showMasterSp') === '0')) continue
      const deco = tree.cloneNode(true) as Element
      for (const el of kids(deco)) if (phOf(el) || el.localName === 'pic') el.remove()
      await draw(deco, (b) => b, 0)
    }
    await draw(all(slide, 'spTree')[0] ?? null, (b) => b, 0)

    const notesPath = relOfType(sRels, 'notesSlide')
    const notesDoc = notesPath ? await xml(zip, notesPath) : null
    const notes = notesDoc
      ? all(notesDoc, 'sp').filter((s) => phOf(s)?.getAttribute('type') === 'body').flatMap((s) => all(s, 'p').map((p) => all(p, 't').map((t) => t.textContent).join(''))).join('\n').trim()
      : ''
    slides.push(await finish(c, notes))
    onProgress(i + 1, paths.length)
  }
  return { slides, warnings: [...warnings] }
}
