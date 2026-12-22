# Security assessment (self-review, not an independent penetration test)

## Controls in place
- File type decided by content signature and matched to extension; 100 MB, 300 slide, image pixel and ZIP expansion limits; unsafe ZIP paths refused; XML with DTDs refused.
- Uploaded content is never inserted as HTML. SVG is sanitised (DOMPurify) and rasterised through `<img>`; all slides are stored as bitmaps.
- CSP (`default-src 'self'`, no inline or remote script, `frame-ancestors 'none'`), nosniff, DENY framing, no referrer, restrictive Permissions-Policy. `wasm-unsafe-eval` is needed for the model; `style-src 'unsafe-inline'` for React style attributes.
- Converter: localhost only by default, Host allow-list (DNS rebinding), custom header plus Origin check (CSRF), size and rate limits, one job at a time, 90 s timeout, isolated temporary LibreOffice profile with macros disabled, files deleted afterwards.
- No accounts, cookies, secrets, database or third-party services, so authentication, IDOR and injection items in the brief do not apply.

## Remaining risks
- LibreOffice parses untrusted documents with your user's rights and is not sandboxed. A crafted file could exploit a LibreOffice bug, and linked external content may not be fully blocked. Keep it updated; open only files you trust.
- PDF.js, the browser image decoders and the model runtime parse untrusted or binary data.
- Browser storage is not encrypted; anyone using this Windows account can read saved slides.
- The MediaPipe library was seen trying to contact `odml.pa.googleapis.com` (in a test page without CSP). The CSP blocks outside connections; **keep these headers on any host**. `npm run dev` does not apply them.
- A parsing bomb inside limits can still freeze the tab.
- Audience window sync uses BroadcastChannel, readable by any page on the same origin: host the app on its own origin.
- Voice control with cloud speech (opt-in) sends audio to the browser vendor.
