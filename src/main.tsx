import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter/index.css'
import './style.css'
import { load, requestPersistence, useStore } from './data/store'
import { Icon, Overlays, go, useRoute } from './ui/common'
import { Home, MatchReport, NewGame } from './ui/play'
import { ImportPlayers, PlayerDetail, PlayerForm, Players } from './ui/players'
import { NewTournament, Tournament, Tournaments } from './ui/tournaments'
import { Stats } from './ui/stats'
import { Settings } from './ui/settings'
import { Connect } from './ui/sync'
import { startSync } from './data/sync'
import { primeVoices } from './ui/caller'
import { Scorer } from './ui/scorer'

let waiting: ServiceWorker | null = null, notify = () => {}
if ('serviceWorker' in navigator && import.meta.env.PROD && location.protocol === 'https:' || location.hostname === 'localhost' && import.meta.env.PROD) {
  navigator.serviceWorker?.register('./sw.js').then(r => {
    const ready = () => { if (r.waiting && navigator.serviceWorker.controller) { waiting = r.waiting; notify() } }
    ready(); r.addEventListener('updatefound', () => r.installing?.addEventListener('statechange', ready))
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void r.update().catch(() => {}) })
  }).catch(() => {})
}
const NAV = [['home', 'Home', 'home'], ['play', 'Play', 'play'], ['tournaments', 'Tournaments', 'cup'], ['players', 'Collection', 'dart'], ['stats', 'Statistics', 'chart']] as const
function App() {
  const [a = 'home', b, c, e] = useRoute(), ready = useStore(s => s.ready), readOnly = useStore(s => s.readOnly), [, tick] = useState(0)
  useEffect(() => { notify = () => tick(n => n + 1); scrollTo(0, 0) }, [a, b])
  if (!ready) return null
  if (a === 'scorer' && b) return <><Scorer key={b} id={b} /><Overlays /></>
  const view = a === 'play' ? <NewGame key={b} preset={b && c ? [b, c, Number(e)] : undefined} />
    : a === 'tournaments' ? (b === 'new' ? <NewTournament /> : b ? <Tournament key={b} id={b} /> : <Tournaments />)
      : a === 'players' ? <Players /> : a === 'import' ? <ImportPlayers /> : a === 'player' && b ? (b === 'new' ? <PlayerForm /> : c === 'edit' ? <PlayerForm key={b} id={b} /> : <PlayerDetail key={b} id={b} />)
        : a === 'stats' ? <Stats tab={b} id={c} /> : a === 'settings' ? <Settings tab={b} /> : a === 'connect' ? <Connect repo={b} token={c} /> : a === 'match' && b ? <MatchReport key={b} id={b} /> : <Home />
  const at = ({ import: 'players', player: 'players', match: 'home', settings: 'home', connect: 'home', '': 'home' } as Record<string, string>)[a] ?? a
  return <><main>{readOnly && <p className="banner">Open in another tab. Read only.</p>}{waiting && <p className="banner">A new version is ready. <button onClick={() => { navigator.serviceWorker.addEventListener('controllerchange', () => location.reload()); waiting?.postMessage('activate') }}>Restart app</button></p>}{view}</main>
    <nav aria-label="Main">{NAV.map(([k, l, i]) => <button key={k} aria-current={at === k ? 'page' : undefined} onClick={() => go(k)}><Icon n={i} /><span>{l}</span></button>)}</nav><Overlays /></>
}
// On Android the system bar must never cover our keys, so there the browser keeps the page above it.
if (/Android/.test(navigator.userAgent)) document.querySelector('meta[name=viewport]')?.setAttribute('content', 'width=device-width,initial-scale=1')
primeVoices()
load().then(() => { void requestPersistence(); void startSync(); createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>) })
  .catch(e => { document.getElementById('root')!.textContent = `Dartsscorer could not open its storage: ${e?.message ?? e}. Private browsing blocks it; open the app in a normal window.` })
