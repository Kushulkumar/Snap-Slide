# Test report (22 December 2026)
Environment: Linux, Node 22, headless Chromium (Playwright 1.63), LibreOffice 24.2. **Not run on Windows 11, Edge, a physical microphone or a projector.**

## Results
- Type check, ESLint, production build: pass.
- Unit and server tests: 20/20 pass.
- Browser tests: 21/21 pass, including 3 that play one real finger-snap recording (supplied by the user, not shipped) into a fake microphone:
  one snap = next, two = previous, three = black end screen, with default settings and no teaching. The same single recording is repeated 0.35 s apart.
- The recording scored 98% in the model at full and 30% volume; it was still detected at 10% volume and missed at 7%.
- `npm audit`: 0 known vulnerabilities.

## Brief's scenarios
| # | Scenario | Status |
|---|---|---|
|1-3| PPTX, PDF, images | Pass (generated files) |
|4-5| Unsupported, corrupted | Pass |
|6| Detect a genuine finger snap | Pass for **one** recording; other hands, rooms and a physical microphone not tested |
|7| Reject normal speech | **NOT TESTED** with real speech |
|8| Reject background music | **NOT TESTED** |
|9| Reject keyboard clicks | Pass on ESC-50: 0 of 40 clips |
|10| Two snaps = previous | Pass with one recording repeated; not with live snapping |
|11| No repeated navigation | Pass (unit) |
|12| Microphone denied | Pass (simulated) |
|13-14| Fullscreen, keyboard | Pass |
|15| Voice navigation | Pass with a **mock** speech service; real recognition not tested |
|16| First/last slide | Pass |
|17| Malicious files | Pass: script SVG, spoofed type, zip bomb, traversal name, damaged files |
|18| Headers, dependencies | Pass |
|19-20| Refresh recovery, data deletion | Pass |

The "microphone to slide" browser test feeds a **synthetic click** through a fake microphone after teaching it. It proves the chain is connected, not that real snaps are recognised.

## False triggers (ESC-50, 2000 clips of 5 s, default sensitivity, no taught profile)
18 clips (0.9%) produced a false snap; 24 false snaps from 8916 sharp sounds.
Worst: can opening 8/40 clips, crackling fire 5/40, clapping 2/40; mouse click, water drops, laughing 1/40.
Keyboard typing, footsteps, door knocks, coughing: 0.
A taught profile makes detection more lenient; its effect on false triggers has **not** been measured.
The test set has no finger snaps, so it says nothing about how often real snaps are missed.
