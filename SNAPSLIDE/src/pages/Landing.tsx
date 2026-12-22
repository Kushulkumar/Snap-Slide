import { Hand, Lock, Mic, Play, Upload } from 'lucide-react'

export function Landing() {
  return (
    <div className="space-y-14">
      <section className="py-14 text-center">
        <h1 className="bg-gradient-to-r from-[#5b8cff] to-[#a06bff] bg-clip-text text-5xl font-extrabold text-transparent sm:text-7xl">One snap. One slide.</h1>
        <p className="mt-4 text-xl">Your Fingers. Your Voice. Your Presentation.</p>
        <p className="dim mx-auto mt-2 max-w-xl">Upload your slides, teach SNAPSLIDE your snap, and present without touching the laptop.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <a className="btn btn-primary" href="#/dashboard"><Play size={16} aria-hidden /> Start presenting</a>
          <a className="btn" href="#/edit"><Upload size={16} aria-hidden /> Upload presentation</a>
        </div>
      </section>
      <section aria-labelledby="f" className="grid gap-4 md:grid-cols-3">
        <h2 id="f" className="sr-only">Features</h2>
        {([[Hand, 'Snap control', 'One snap for next, two for previous, three to end on a black screen. Change or switch off any of them.'],
          [Mic, 'Backup controls', 'Voice, keyboard, mouse, touch, presenter notes, timer, black screen and laser pointer.'],
          [Lock, 'Stays on your laptop', 'Slides and snap audio are processed in your browser. Nothing is recorded or uploaded.']] as const).map(([Icon, t, d]) => (
          <div key={t} className="card"><Icon aria-hidden className="mb-3 text-[#8f7bff]" /><h3 className="font-bold">{t}</h3><p className="dim text-sm">{d}</p></div>
        ))}
      </section>
      <section className="card">
        <h2 className="mb-3 text-xl font-bold">How it works</h2>
        <ol className="list-inside list-decimal space-y-1">
          <li>Upload PPTX, PDF or images (PPT and ODP need LibreOffice).</li>
          <li>Open Microphone, measure room noise and teach your snap.</li>
          <li>Present in fullscreen. Snap.</li>
        </ol>
      </section>
      <section className="card">
        <h2 className="mb-2 text-xl font-bold">Security and privacy</h2>
        <p className="dim text-sm">No account, no analytics service, no cloud storage. Files are checked by content before opening. Saved slides sit in this browser's storage, which is <strong>not encrypted</strong>: delete them on shared computers. Voice control is off unless you turn it on; some browsers process speech on their own servers, and SNAPSLIDE asks before allowing that.</p>
      </section>
    </div>
  )
}
