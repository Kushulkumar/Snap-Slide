// Copies the wasm and font assets from installed packages so the app never needs a CDN.
import { cpSync } from 'node:fs'
cpSync('node_modules/@mediapipe/tasks-audio/wasm', 'public/wasm', { recursive: true })
for (const d of ['cmaps', 'standard_fonts', 'wasm']) cpSync(`node_modules/pdfjs-dist/${d}`, `public/pdfjs/${d}`, { recursive: true })
