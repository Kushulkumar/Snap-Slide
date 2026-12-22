export type VoiceCommand =
  | { type: 'next' | 'prev' | 'first' | 'last' | 'pause' | 'resume' | 'exit' | 'start' | 'black' }
  | { type: 'goto'; slide: number }

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

export function parseNumber(text: string): number | null {
  if (/^\d{1,3}$/.test(text)) return Number(text)
  const alias: Record<string, string> = { to: 'two', too: 'two', for: 'four' }
  let total = 0, seen = false
  for (const raw of text.split(/[\s-]+/)) {
    const w = alias[raw] ?? raw
    if (ONES.includes(w)) total += ONES.indexOf(w)
    else if (TENS.indexOf(w) > 1) total += TENS.indexOf(w) * 10
    else if (w === 'hundred') total = (total || 1) * 100
    else if (w === 'and') continue
    else return null
    seen = true
  }
  return seen ? total : null
}

/** Only whole phrases count, so ordinary sentences containing "next" do nothing. */
export function parseCommand(heard: string): VoiceCommand | null {
  const t = heard.toLowerCase().replace(/[.,!?]/g, '').trim().replace(/\s+/g, ' ')
  const fixed: Record<string, VoiceCommand['type']> = {
    'next slide': 'next', 'previous slide': 'prev', 'first slide': 'first', 'last slide': 'last',
    'pause presentation': 'pause', 'resume presentation': 'resume', 'exit presentation': 'exit',
    'start presentation': 'start', 'black screen': 'black',
  }
  if (fixed[t]) return { type: fixed[t] } as VoiceCommand
  const m = t.match(/^go to slide (?:number )?(.+)$/)
  const n = m ? parseNumber(m[1]) : null
  return n ? { type: 'goto', slide: n } : null
}

interface Recognition {
  lang: string; continuous: boolean; interimResults: boolean; processLocally?: boolean
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void; abort(): void
}
type Ctor = (new () => Recognition) & { available?: (o: { langs: string[]; processLocally: boolean }) => Promise<string> }
const ctor = (): Ctor | undefined => (window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: Ctor }).webkitSpeechRecognition

/** Starts listening. Audio only leaves the device if `allowCloud` is true and no on-device model exists. */
export async function startVoice(lang: string, allowCloud: boolean, onCommand: (c: VoiceCommand) => void, onStatus: (s: string) => void): Promise<() => void> {
  const C = ctor()
  if (!C) { onStatus('Voice control is not supported in this browser (try Chrome or Edge).'); return () => {} }
  let local = false
  try { local = (await C.available?.({ langs: [lang], processLocally: true })) === 'available' } catch { /* unsupported */ }
  if (!local && !allowCloud) {
    onStatus('Voice is off: no on-device speech model. You can allow cloud speech in Settings.')
    return () => {}
  }
  let stopped = false, fails = 0
  const r = new C()
  r.lang = lang
  r.continuous = true
  r.interimResults = false
  if (local) r.processLocally = true
  r.onresult = (e) => {
    fails = 0
    for (let i = e.resultIndex; i < e.results.length; i++)
      if (e.results[i].isFinal) {
        const c = parseCommand(e.results[i][0].transcript)
        if (c) onCommand(c)
      }
  }
  r.onerror = (e) => {
    if (e.error === 'no-speech') return
    fails++
    if (['not-allowed', 'service-not-allowed', 'language-not-supported'].includes(e.error)) stopped = true
    onStatus(`Voice control error: ${e.error}.`)
  }
  r.onend = () => { if (!stopped && fails < 4) setTimeout(() => { if (!stopped) try { r.start() } catch { /* already running */ } }, 300 + fails * 1000) }
  try { r.start(); onStatus(local ? 'Voice ready (on-device)' : 'Voice ready (browser cloud service)') } catch { onStatus('Voice control could not start.') }
  return () => { stopped = true; r.abort() }
}
