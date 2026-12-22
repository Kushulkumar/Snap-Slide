export const LIMITS = {
  fileBytes: 100 * 1024 * 1024,
  slides: 300,
  zipEntries: 4000,
  zipEntryBytes: 60 * 1024 * 1024,
  zipTotalBytes: 400 * 1024 * 1024,
  zipRatio: 150,
  imagePixels: 50_000_000,
}
export type Kind = 'pdf' | 'png' | 'jpg' | 'webp' | 'svg' | 'pptx' | 'odp' | 'ppt'

export class UserError extends Error {
  recovery: string
  constructor(message: string, recovery: string) {
    super(message)
    this.name = 'UserError'
    this.recovery = recovery
  }
}

const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to))

export interface ZipEntry { name: string; size: number; compressed: number }

/** Reads the ZIP central directory without decompressing anything. */
export function inspectZip(bytes: Uint8Array): ZipEntry[] {
  const bad = () => new UserError('This file is damaged (invalid ZIP structure).', 'Re-save it in your presentation app and upload again.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let eocd = -1
  for (let i = bytes.length - 22; i >= 0 && i >= bytes.length - 22 - 65535; i--)
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  if (eocd < 0) throw bad()
  const count = view.getUint16(eocd + 10, true)
  let at = view.getUint32(eocd + 16, true)
  if (count > LIMITS.zipEntries) throw new UserError('This file contains too many internal parts.', 'Export it as PDF and upload that.')
  const out: ZipEntry[] = []
  let total = 0
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) throw bad()
    const compressed = view.getUint32(at + 20, true), size = view.getUint32(at + 24, true)
    const nameLen = view.getUint16(at + 28, true)
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen))
    total += size
    if (size > LIMITS.zipEntryBytes || total > LIMITS.zipTotalBytes || (size > 1_000_000 && size / Math.max(1, compressed) > LIMITS.zipRatio))
      throw new UserError('This file expands to an unsafe size (possible decompression bomb).', 'Compress large media or export as PDF.')
    if (name.startsWith('/') || name.split(/[\\/]/).includes('..')) throw new UserError('This file contains unsafe internal paths.', 'Do not open this file; get a clean copy.')
    out.push({ name, size, compressed })
    at += 46 + nameLen + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  return out
}

/** Identify a file by its content; the extension must agree. */
export function identify(name: string, bytes: Uint8Array): Kind {
  const ext = name.toLowerCase().split('.').pop() ?? ''
  if (!bytes.length) throw new UserError('This file is empty.', 'Choose a different file.')
  if (bytes.length > LIMITS.fileBytes) throw new UserError(`This file is larger than ${LIMITS.fileBytes / 1048576} MB.`, 'Compress its images or split it, then upload again.')
  let kind: Kind | null = null
  if (ascii(bytes, 0, 5) === '%PDF-') kind = 'pdf'
  else if (bytes[0] === 0x89 && ascii(bytes, 1, 4) === 'PNG') kind = 'png'
  else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) kind = 'jpg'
  else if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') kind = 'webp'
  else if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) kind = ext === 'ppt' ? 'ppt' : null
  else if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const names = new Set(inspectZip(bytes).map((e) => e.name))
    if (names.has('ppt/presentation.xml')) kind = 'pptx'
    else if (ext === 'odp' && names.has('content.xml') && names.has('mimetype')) kind = 'odp'
  } else if (ext === 'svg' && /^\uFEFF?\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^[>]*>\s*)?<svg[\s>]/i.test(new TextDecoder().decode(bytes.subarray(0, 4096)))) kind = 'svg'
  const expected = ext === 'jpeg' ? 'jpg' : ext
  if (!kind) throw new UserError(`"${name}" is not a supported or intact file.`, 'Use PPTX, PDF, PNG, JPG, WEBP, SVG, or PPT/ODP with the converter.')
  if (kind !== expected) throw new UserError(`"${name}" is really a ${kind.toUpperCase()} file, not .${ext}.`, 'Rename it with the correct extension if you trust it.')
  return kind
}
