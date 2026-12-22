# SNAPSLIDE

Control your slides by snapping your fingers. Runs in your browser; slides and microphone audio stay on your computer.

## Run it on Windows 11 (quickest)
1. Install **Node.js LTS (22 or newer)** from https://nodejs.org.
2. Unzip the folder and double-click **start.bat**. (The app is already built; nothing else to download.)
3. Use **Chrome or Edge** at http://localhost:4173. Keep the black window open while presenting.
4. Optional, for faithful PPTX and for PPT/ODP: install **LibreOffice** (libreoffice.org), then restart start.bat. The window should say `converter: on`.

## First use (do this in the room you will present in)
1. **Upload** your presentation and check every slide.
2. **Microphone** → allow → *Calibrate background noise* (stay quiet) → *Teach my snap* (8 snaps).
3. Test: snap once, twice, three times quickly. Then talk, clap and type; nothing should trigger. Adjust sensitivity.
4. **Present** → *Start presentation*. Keep a clicker or the arrow keys as backup.

Defaults: 1 snap next · 2 previous · 3 end the show (black screen; ← returns if it was a mistake, Esc closes). Keys: arrows/Space, Home, End, B black, P pause, N notes, L laser, F fullscreen, Esc exit.
While paused, only the pause and end commands, "resume", "exit" and the keyboard/buttons work.

**Projector:** press *Audience window*, drag it to the projector (double-click it for fullscreen), and keep the main window with notes on your laptop.

## Develop
```
npm install            # also copies wasm/font assets
npm run dev            # http://localhost:5173  (run `npm start` in a second terminal for the converter)
npm run lint
npm run build          # type check + production build into dist/
npm start              # serve dist/ with security headers
npm test               # unit and server tests (needs LibreOffice; run `python scripts/fixtures.py` to rebuild fixtures)
npx playwright install chromium && npm run test:e2e
node scripts/eval.mjs <path-to-ESC-50>   # false-trigger measurement
```

## Deploy
- **Static host (Netlify, Cloudflare Pages):** publish `dist/`. `dist/_headers` carries the security headers; other hosts need the values from `server/headers.mjs`. HTTPS is required for the microphone. PPT/ODP conversion is not available there.
- **Own server:** `node server/server.mjs` behind an HTTPS reverse proxy; set `ALLOWED_HOSTS`. Do **not** expose the converter to untrusted users: it has no login and should then be sandboxed in a container as well.

## Structure
```
src/audio    onset detection, features, YAMNet, decision, snap counting, engine
src/files    validation, PDF / PPTX / image / SVG import
src/control  voice commands
src/pages    landing, dashboard, editor, microphone, presentation, settings
src/storage  IndexedDB and preferences
server       static server, security headers, optional LibreOffice converter
tests        unit, server and browser tests     docs  reports and limitations
```

## Choices that differ from the original brief
Vite + React instead of Next.js (no backend pages needed, and a strict CSP is simpler). CSS transitions instead of Framer Motion. A built-in canvas renderer instead of PptxGenJS, which creates PPTX files but does not display them.

## Third-party
YAMNet model (Google, Apache-2.0), MediaPipe Tasks Audio (Apache-2.0), PDF.js (Apache-2.0), React (MIT), JSZip (MIT), DOMPurify (Apache-2.0/MPL-2.0), Lucide (ISC), Tailwind (MIT).
The model file was taken from the npm package `@apocaliss92/scrypted-yamnet@0.0.3`
(SHA-256 `10c95ea3eb9a7bb4cb8bddf6feb023250381008177ac162ce169694d05c317de`); it has **not** been checked against Google's own download. Replace it with the official file before wider distribution.
