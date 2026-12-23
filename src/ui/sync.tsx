import { useMemo, useState } from 'react'
import qrcode from 'qrcode-generator'
import { useStore } from '../data/store'
import { cleanRepo, connect, disconnect, resume, sync, useSync } from '../data/sync'
import { Dialog, Field, Page, confirm, go, run, toast } from './common'

const NAME = 'dartsscorer-data'
/** On GitHub Pages the address starts with the name of the account. */
const owner = /^([\w-]+)\.github\.io$/.exec(location.hostname)?.[1] ?? ''
const NEW_REPO = `https://github.com/new?name=${NAME}&visibility=private`
const NEW_KEY = `https://github.com/settings/personal-access-tokens/new?name=Dartsscorer&contents=write&expires_in=none`
const when = (t?: number) => t ? new Date(t).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'not yet'

function Code({ text }: { text: string }) {
  const src = useMemo(() => { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createDataURL(6, 24) }, [text])
  return <img className="qr" src={src} alt="Code that connects another device" />
}
export function SyncPanel() {
  const s = useSync(), readOnly = useStore(x => x.readOnly), [repo, setRepo] = useState(owner ? `${owner}/${NAME}` : ''), [token, setToken] = useState(''), [busy, setBusy] = useState(false), [code, setCode] = useState(false)
  const start = async () => { setBusy(true); await run(() => connect({ repo: cleanRepo(repo), token: token.trim() })); setBusy(false); setToken('') }
  if (s.target) return <><section className="stack"><h2>Sync between devices</h2>
    <p>{!s.on ? 'Paused, because you restored other data here. When you switch it on, this device and the online data are merged. Nothing is deleted.' : s.busy ? 'Syncing…' : s.error ? <span className="warn">{s.error}</span> : 'On. The app fetches changes when you open it and sends yours by itself.'}</p>
    <p className="muted">Storage: {s.target.repo}<br />Last sync: {when(s.at)}</p>
    <div className="actions">{s.on ? <button className="primary" disabled={s.busy || readOnly} onClick={() => sync()}>Sync now</button> : <button className="primary" disabled={readOnly} onClick={() => run(resume)}>Switch on and merge</button>}
      {location.protocol !== 'file:' && <button onClick={() => setCode(true)}>Connect another device</button>}</div>
    <p className="muted">A match in progress and the settings stay on this device. A finished match is sent within seconds.</p>
    <button className="danger ghost" onClick={async () => { if (await confirm({ title: 'Disconnect this device?', body: 'Your data stays here and online. Changes are no longer exchanged.', yes: 'Disconnect', danger: true })) await run(disconnect) }}>Disconnect</button></section>
    {code && <Dialog title="Connect another device" onClose={() => setCode(false)}><p>Scan this code with the camera of your phone and open the link.</p><Code text={`${location.origin}${location.pathname}#/connect/${encodeURIComponent(s.target.repo)}/${encodeURIComponent(s.target.token)}`} /><p className="warn">The code contains your key. Do not share it or take a screenshot of it.</p></Dialog>}</>
  return <section className="stack"><h2>Sync between devices</h2><p>Your data goes to a private storage in your own GitHub account. Set it up once, then each device fetches and sends changes by itself.</p>
    <ol className="guide"><li><a href={NEW_REPO} target="_blank" rel="noreferrer">Create the storage</a>. Check that it says “Private”, then tap “Create repository”.</li>
      <li><a href={NEW_KEY} target="_blank" rel="noreferrer">Create the key</a>. Under “Repository access” choose “Only select repositories” and pick {NAME}. Then tap “Generate token” and copy it.</li>
      <li>Paste the key here.</li></ol>
    <div className="form"><Field label="Storage (owner/name)"><input value={repo} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder={`your-name/${NAME}`} onChange={e => setRepo(e.target.value)} /></Field>
      <Field label="Key"><input type="password" autoComplete="off" value={token} placeholder="github_pat_…" onChange={e => setToken(e.target.value)} /></Field>
      <button className="primary" disabled={busy || readOnly || !repo.trim() || !token.trim()} onClick={start}>{busy ? 'Connecting…' : 'Connect and merge'}</button></div></section>
}
/** Opened by the code from another device. Nothing is sent before the person agrees to the named storage. */
export function Connect({ repo = '', token = '' }: { repo?: string; token?: string }) {
  const [t] = useState(() => { try { return { repo: cleanRepo(decodeURIComponent(repo)), token: decodeURIComponent(token) } } catch { return { repo: '', token: '' } } }), [busy, setBusy] = useState(false), n = useStore(s => s.players.length), old = useSync().target
  const yes = async () => { setBusy(true); const ok = await run(async () => { await connect(t); return true }); setBusy(false); if (ok) { toast('Connected.'); go('settings/sync', true) } }
  return <Page title="Connect this device" up="home"><p>Sync this device with the storage <b>{t.repo || '?'}</b>?</p>
    <p className="muted">{n ? `The ${n} dart sets here and the online data are merged. Sets with the same name become one. A copy of the present data is kept on this device.` : 'All dart sets, matches and tournaments are fetched.'}{old && old.repo !== t.repo ? ` This replaces the connection to ${old.repo}.` : ''}</p>
    <p className="muted">Only go on if this is your own storage.</p>
    <div className="actions"><button onClick={() => go('home', true)}>Cancel</button><button className="primary" disabled={busy || !t.repo || !t.token} onClick={yes}>{busy ? 'Connecting…' : 'Connect and merge'}</button></div></Page>
}
