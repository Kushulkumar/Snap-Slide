import { Component, StrictMode, useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Zap } from 'lucide-react'
import './index.css'
import { Landing } from './pages/Landing'
import { Dashboard } from './pages/Dashboard'
import { Editor } from './pages/Editor'
import { Calibrate } from './pages/Calibrate'
import { Present, Audience } from './pages/Present'
import { SettingsPage } from './pages/Settings'
import { loadSettings } from './storage/prefs'

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="mx-auto max-w-md p-8 text-center">
        <p className="mb-4">Something went wrong on this screen. Your saved presentations are unaffected.</p>
        <button className="btn btn-primary" onClick={() => { location.hash = '#/dashboard'; location.reload() }}>Reload</button>
      </main>
    )
  }
}

function App() {
  const [{ hash, visit }, setRoute] = useState({ hash: location.hash, visit: 0 })
  useEffect(() => {
    const on = () => setRoute((r) => ({ hash: location.hash, visit: r.visit + 1 }))
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  useEffect(() => { document.documentElement.dataset.theme = loadSettings().theme }, [hash])
  const [, page = '', id = ''] = hash.split('/')
  if (page === 'present') return <Present key={id} id={id} />
  if (page === 'audience') return <Audience key={id} id={id} />
  const body =
    page === 'dashboard' ? <Dashboard /> :
    page === 'edit' ? <Editor key={id || visit} id={id} /> :
    page === 'calibrate' ? <Calibrate back={id} /> :
    page === 'settings' ? <SettingsPage /> : <Landing />
  return (
    <>
      <header className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-5 py-4">
        <a href="#/" className="flex items-center gap-2 text-lg font-extrabold tracking-wide"><Zap aria-hidden className="text-[#6f8cff]" /> SNAPSLIDE</a>
        <nav className="ml-auto flex gap-4 text-sm font-medium" aria-label="Main">
          {[['dashboard', 'Dashboard'], ['edit', 'Upload'], ['calibrate', 'Microphone'], ['settings', 'Settings']].map(([p, label]) => (
            <a key={p} href={`#/${p}`} aria-current={page === p ? 'page' : undefined} className={page === p ? '' : 'dim'}>{label}</a>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-5 pb-16">{body}</main>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Boundary><App /></Boundary></StrictMode>)
