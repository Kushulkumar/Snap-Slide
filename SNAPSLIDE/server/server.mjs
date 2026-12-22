// Serves the built app with security headers and offers optional local Office -> PDF conversion.
import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { SECURITY_HEADERS } from './headers.mjs'

const DIST = fileURLToPath(new URL('../dist', import.meta.url))
const MAX = 100 * 1024 * 1024
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.json': 'application/json', '.tflite': 'application/octet-stream', '.ttf': 'font/ttf' }
const MAGIC = { pptx: [0x50, 0x4b], odp: [0x50, 0x4b], ppt: [0xd0, 0xcf, 0x11, 0xe0] }

export function findSoffice() {
  const list = [process.env.SOFFICE_PATH, 'C:\\Program Files\\LibreOffice\\program\\soffice.exe', 'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe', '/usr/bin/soffice', '/Applications/LibreOffice.app/Contents/MacOS/soffice']
  return list.find((p) => p && existsSync(p)) ?? null
}

const PROFILE = `<?xml version="1.0" encoding="UTF-8"?><oor:items xmlns:oor="http://openoffice.org/2001/registry">
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="BlockUntrustedRefererLinks" oor:op="fuse"><value>true</value></prop></item>
</oor:items>`

async function convert(bytes, type, soffice) {
  const dir = await mkdtemp(path.join(tmpdir(), 'snapslide-'))
  try {
    const input = path.join(dir, `input.${type}`), profile = path.join(dir, 'profile')
    await mkdir(path.join(profile, 'user'), { recursive: true })
    await writeFile(path.join(profile, 'user', 'registrymodifications.xcu'), PROFILE)
    await writeFile(input, bytes, { mode: 0o600 })
    await new Promise((res, rej) =>
      execFile(soffice, [`-env:UserInstallation=${pathToFileURL(profile)}`, '--headless', '--norestore', '--convert-to', 'pdf', '--outdir', dir, input],
        { timeout: 90_000, windowsHide: true }, (e) => (e ? rej(e) : res())))
    return await readFile(path.join(dir, 'input.pdf'))
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  }
}

export function createApp({ dist = DIST, soffice = findSoffice(), hosts = (process.env.ALLOWED_HOSTS ?? '').split(',').filter(Boolean) } = {}) {
  let busy = false
  const hits = []
  return createServer(async (req, res) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v)
    const send = (code, body, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type }); res.end(type === 'application/json' ? JSON.stringify(body) : body) }
    try {
      // Rejecting unknown Host names blocks DNS-rebinding attacks on a localhost service.
      const host = req.headers.host ?? ''
      const name = host.replace(/:\d+$/, '')
      if (!['localhost', '127.0.0.1', '[::1]', ...hosts].includes(name)) return send(421, { error: 'Unknown host.' })
      const url = new URL(req.url ?? '/', `http://${host}`)
      if (url.pathname === '/api/health') return send(200, { ok: true, converter: !!soffice })
      if (url.pathname === '/api/convert') {
        if (req.method !== 'POST') return send(405, { error: 'Method not allowed.' })
        const origin = req.headers.origin
        if (req.headers['x-snapslide'] !== '1' || (origin && new URL(origin).host !== host)) return send(403, { error: 'Request refused.' })
        const type = url.searchParams.get('type') ?? ''
        if (!Object.hasOwn(MAGIC, type)) return send(400, { error: 'Unsupported type.' })
        if (!soffice) return send(503, { error: 'LibreOffice is not installed.' })
        const now = Date.now()
        while (hits.length && now - hits[0] > 60_000) hits.shift()
        if (hits.length >= 10 || busy) return send(429, { error: 'The converter is busy. Try again shortly.' })
        if (Number(req.headers['content-length'] ?? 0) > MAX) return send(413, { error: 'File is too large.' })
        hits.push(now)
        busy = true
        try {
          const chunks = []
          let size = 0
          for await (const c of req) { size += c.length; if (size > MAX) return send(413, { error: 'File is too large.' }); chunks.push(c) }
          const bytes = Buffer.concat(chunks)
          if (!MAGIC[type].every((b, i) => bytes[i] === b)) return send(415, { error: 'File content does not match its type.' })
          return send(200, await convert(bytes, type, soffice), 'application/pdf')
        } finally {
          busy = false
        }
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, { error: 'Method not allowed.' })
      let file = path.join(dist, path.normalize(decodeURIComponent(url.pathname)))
      if (file !== dist && !file.startsWith(dist + path.sep)) return send(404, { error: 'Not found.' })
      if ((await stat(file).catch(() => null))?.isDirectory()) file = path.join(file, 'index.html')
      const body = await readFile(file).catch(() => null)
      if (!body) return send(404, { error: 'Not found.' })
      send(200, body, TYPES[path.extname(file)] ?? 'application/octet-stream')
    } catch (e) {
      console.error(e) // details stay in the server log
      if (!res.headersSent) send(400, { error: 'The request could not be processed.' })
      else res.end()
    }
  })
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const port = Number(process.env.PORT ?? 4173), bind = process.env.BIND ?? '127.0.0.1'
  createApp().listen(port, bind, () => console.log(`SNAPSLIDE: http://localhost:${port}  (converter: ${findSoffice() ? 'on' : 'off'})`))
}
