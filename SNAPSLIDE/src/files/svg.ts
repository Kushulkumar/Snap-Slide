import DOMPurify from 'dompurify'
import { UserError } from './validate'

/** Removes script, event handlers, foreignObject and every external reference. */
export function sanitizeSvg(source: string): string {
  const purify = DOMPurify(window)
  purify.addHook('uponSanitizeAttribute', (_node, data) => {
    if (/^(xlink:)?href$/.test(data.attrName) && !/^(#|data:image\/(png|jpe?g|webp);base64,)/i.test(data.attrValue)) data.keepAttr = false
    if (/url\s*\(\s*(?!['"]?#)/i.test(data.attrValue)) data.keepAttr = false
  })
  purify.addHook('uponSanitizeElement', (node, data) => {
    if (data.tagName === 'style' && /@import|url\s*\(\s*(?!['"]?#)/i.test(node.textContent ?? '')) node.textContent = ''
  })
  const clean = purify.sanitize(source, { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ['foreignObject', 'script', 'a'] })
  if (!/^\s*<svg[\s>]/i.test(clean)) throw new UserError('This SVG has no safe drawable content.', 'Export it as PNG instead.')
  return clean.includes('xmlns=') ? clean : clean.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
}
