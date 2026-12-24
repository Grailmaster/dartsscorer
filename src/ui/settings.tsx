import { pause } from '../data/sync'
import { SyncPanel } from './sync'
import { useEffect, useState } from 'react'
import { commit, dataset, get, markBackup, previousDataset, replaceAll, requestPersistence, useStore, type Settings as Cfg } from '../data/store'
import { fromSheets, toSheets, type Restored } from '../data/archive'
import { readXlsx, writeXlsx, XLSX_MIME } from '../data/xlsx'
import { validRoute } from '../domain/checkout'
import { label, parseField } from '../domain/x01'
import { uid } from '../domain/util'
import { Choice, Dialog, Field, Page, Stepper, Tabs, Toggle, confirm, download, go, run, toast } from './common'
import { bestVoice, call, say, voices } from './caller'
import { ALL, addRecordings, play, recording } from './crowd'
import { SOUNDS } from '../domain/crowd'

declare const __VERSION__: string
export const save = (p: Partial<Cfg>) => run(() => commit(() => ({ settings: p })))
function Recordings() {
  const assets = useStore(x => x.assets)
  const add = async (files: FileList | null, only?: (typeof ALL)[number]) => { if (files?.length) await run(async () => { const r = await addRecordings([...files], only); toast(r.unknown.length ? `No sound recognised in the name: ${r.unknown.join(', ')}` : r.added.length === 1 ? 'Recording added' : `${r.added.length} recordings added`) }) }
  return <><h4>Recordings</h4><p className="muted">Pick one or several files. Their names tell the app where they belong, for example “180” or “laugh”. They stay in your own data and reach your other devices through the sync.</p>
    <label className="button">Add recordings<input hidden type="file" accept="audio/*" multiple onChange={e => { void add(e.target.files); e.target.value = '' }} /></label>
    <ul className="plain sounds">{ALL.map(k => { const has = recording(assets, k); return <li key={k}><span>{SOUNDS[k]}{!has && <small className="muted">No recording</small>}</span>{has && <button className="link" aria-label={`Play ${SOUNDS[k]}`} onClick={() => play(k)}>Play</button>}<label className="link">{has ? 'Replace' : 'Add'}<input hidden type="file" accept="audio/*" onChange={e => { void add(e.target.files, k); e.target.value = '' }} /></label></li> })}</ul></>
}
export function ScoreboardSettings() {
  const s = useStore(x => x.settings), [, tick] = useState(0)
  useEffect(() => { const f = () => tick(n => n + 1); if ('speechSynthesis' in window) speechSynthesis.addEventListener?.('voiceschanged', f); return () => { if ('speechSynthesis' in window) speechSynthesis.removeEventListener?.('voiceschanged', f) } }, [])
  const t = (k: keyof Cfg, l: string, hint?: string) => <Toggle label={l} hint={hint} value={!!s[k]} onChange={v => save({ [k]: v })} />
  return <div className="form groups">
    <section className="card"><h3>Checkout</h3>{t('showCheckout', 'Show checkout suggestions')}{t('showTarget', 'Show target shortcut', 'Records misses at a double with one tap')}{t('showDrift', 'Show drift before the throw', 'For sets that tend to go left or right')}</section>
    <section className="card"><h3>Audio</h3><Field label="Volume"><input type="range" min={0.1} max={1} step={0.1} value={s.volume} onChange={e => save({ volume: +e.target.value })} /></Field>{t('effects', 'Sound effects')}
    <Choice label="Caller" value={s.caller} options={[['off', 'Off'], ['scores', 'Scores only'], ['full', 'Full match'], ['arena', 'Arena']]} onChange={v => save({ caller: v })} />
    {s.caller !== 'off' && <>{t('names', 'Player names')}{t('checkoutCalls', 'Checkout calls')}
      <Field label="Voice" hint={voices().length ? 'English voices this browser offers. Each browser has its own list.' : 'This browser offers no list of English voices, so it picks the voice itself.'}><select value={s.voice} onChange={e => save({ voice: e.target.value })}><option value="">Best British voice{voices().length ? ` (${bestVoice(voices())!.name})` : ''}</option>{voices().map(v => <option key={v.voiceURI} value={v.voiceURI}>{v.name} ({v.lang})</option>)}</select></Field>
      <button onClick={() => { call.score(180); if (!voices().length) toast('No English voice found on this device.') }}>Test caller</button></>}</section>
    <section className="card"><h3>Crowd</h3>{t('crowd', 'Crowd')}{s.crowd && <>{t('crowd80', 'Scores from 80 to 99')}{t('crowdScores', 'Scores from 100', 'With its own sound for 180')}{t('crowdFinishes', 'Finishes', 'Checkouts from 100, the 170 and the match')}{t('crowdLaugh', 'Laugh at 1, 5 and 20', 'One single of each in the same visit')}{t('crowdAww', 'Near misses', 'Bust on a finish, or two missed darts for the match')}{t('crowdMurmur', 'Murmur of the hall', 'A few seconds at the start, and when a checkout would win the set or the match')}<Recordings /></>}</section>
    <section className="card"><h3>Visual</h3>{t('showStats', 'Show statistics')}<Choice label="Statistics scope" value={s.scope} options={[['leg', 'Current leg'], ['match', 'Whole match']]} onChange={v => save({ scope: v })} />{t('animations', 'Animations')}</section>
    <section className="card"><h3>Device</h3>{t('vibration', 'Vibration feedback')}{'wakeLock' in navigator ? t('awake', 'Keep screen awake') : <p className="muted">Keep screen awake: unavailable on this device.</p>}</section>
  </div>
}
function Routes() {
  const s = useStore(x => x.settings), [n, setN] = useState(''), [r, setR] = useState('')
  const add = () => { const rest = Number(n), route = r.trim().split(/[\s,]+/).map(parseField); if (route.some(x => !x) || !validRoute(rest, route as string[], 'double')) return toast('This is not a legal double-out route for that score.'); void save({ favourites: { ...s.favourites, [rest]: route.join(' ') } }); setN(''); setR('') }
  return <section><h2>Favourite routes</h2><p className="muted">Shown first for double out.</p><ul className="plain">{Object.entries(s.favourites).map(([k, v]) => <li key={k}><b>{k}</b> {v.split(' ').map(label).join(' · ')} <button className="link" onClick={() => { const f = { ...s.favourites }; delete f[k]; void save({ favourites: f }) }}>Remove</button></li>)}</ul><div className="row2"><Field label="Score"><input inputMode="numeric" value={n} onChange={e => setN(e.target.value)} placeholder="121" /></Field><Field label="Route"><input value={r} onChange={e => setR(e.target.value)} placeholder="T20 11 BULL" /></Field></div><button disabled={!n || !r} onClick={add}>Add route</button></section>
}
export async function backup() {
  await run(async () => {
    const id = uid(), data = writeXlsx(toSheets(dataset(), id, __VERSION__)), stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-'), name = `dartsscorer-backup-${stamp}.xlsx`
    const file = new File([data as BlobPart], name, { type: XLSX_MIME })
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: name }) } catch (e) { if ((e as Error).name === 'AbortError') return; download(data, name, XLSX_MIME) } } else download(data, name, XLSX_MIME)
    await markBackup(id); toast('Backup created. Keep it somewhere other than this device.')
  })
}
/** Sync stops first, so that restored data is never taken for deliberate deletions. */
const restore = async (d: Parameters<typeof replaceAll>[0]) => { await pause(); await replaceAll(d) }
function Data() {
  const st = useStore(s => s), [found, setFound] = useState<Restored | null>(null), [old, setOld] = useState<Awaited<ReturnType<typeof previousDataset>>>()
  useEffect(() => { void previousDataset().then(setOld) }, [st.meta])
  const open = (f?: File) => f && run(async () => setFound(fromSheets(readXlsx(new Uint8Array(await f.arrayBuffer())))))
  const changed = st.meta.revision > (st.meta.backedUpRevision ?? 0)
  const behind = found && st.players.length > 0 && !(st.meta.snapshotId && (found.snapshotId === st.meta.snapshotId || found.ancestors.includes(st.meta.snapshotId)) && !changed)
  const when = (t?: number) => t ? new Date(t).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'never'
  return <><section><h2>Backup</h2><p>One Excel workbook holds all your sets, photos, tournaments and every dart. It also moves your data to another device.</p><p className="muted">Last backup: {when(st.meta.backedUpAt)}{changed && st.meta.backedUpAt ? ' · changes since then' : ''}</p>
    <div className="actions"><button className="primary" onClick={backup}>Export full workbook</button><label className="button">Restore workbook<input hidden type="file" accept=".xlsx" onChange={e => { void open(e.target.files?.[0]); e.target.value = '' }} /></label></div></section>
    <section><h2>Storage</h2><p>{st.persisted ? 'Protected. The browser will not clear your data on its own.' : 'Not protected yet. The browser may clear data when space is low.'}</p>{!st.persisted && <button onClick={async () => { await requestPersistence(); if (!get().persisted) toast('The browser refused for now. Install the app and try again, and keep backups.') }}>Protect storage</button>}</section>
    {old && <section><h2>Previous data</h2><p>The data from before your last restore or first sync ({when(old.at)}) is still here.</p><button onClick={async () => { if (await confirm({ title: 'Bring back the previous data?', body: 'It replaces what is on this device now.', yes: 'Bring back', danger: true })) { await run(() => restore(old.data)); go('home') } }}>Bring back</button></section>}
    {found && <Dialog title="Restore workbook" onClose={() => setFound(null)} actions={<><button onClick={() => setFound(null)}>Cancel</button><button className={behind ? 'danger' : 'primary'} onClick={async () => { await run(() => restore(found.data)); setFound(null); toast('Data restored.'); go('home') }}>Replace local data</button></>}>
      <dl className="facts"><div><dt>Exported</dt><dd>{when(Date.parse(found.exportedAt))}</dd></div><div><dt>Last dart</dt><dd>{when(found.lastDart)}</dd></div><div><dt>Dart sets</dt><dd>{found.data.players.length} <small>(here {st.players.length})</small></dd></div><div><dt>Matches</dt><dd>{found.data.matches.length} <small>(here {st.matches.length})</small></dd></div><div><dt>Tournaments</dt><dd>{found.data.comps.length} <small>(here {st.comps.length})</small></dd></div></dl>
      {behind && <p className="warn">This device has data that the workbook does not contain. Export it first if you want to keep it.</p>}</Dialog>}</>
}
export function Settings({ tab = 'match' }: { tab?: string }) {
  const s = useStore(x => x.settings)
  const T = [['match', 'Scoreboard'], ['sync', 'Sync'], ['data', 'Data & backup'], ['about', 'About']] as const
  return <Page title="Settings" up="home"><Tabs label="Settings" value={tab as typeof T[number][0]} options={T} onChange={v => go('settings/' + v, true)} />
    {tab === 'sync' && <SyncPanel />}
    {tab === 'match' && <><ScoreboardSettings /><section><h2>Planning</h2><Stepper label="Minutes per leg" value={s.minutesPerLeg} min={1} max={15} hint="Used until 10 legs are timed" onChange={v => save({ minutesPerLeg: v })} /></section><section><h2>TOP</h2><Field label="Scoring darts that count per set" hint="About 20 per leg. Older darts drop out."><select value={s.topWindow} onChange={e => save({ topWindow: Number(e.target.value) })}>{[1000, 2000, 3000, 5000].map(n => <option key={n} value={n}>Last {n.toLocaleString('en-GB')}</option>)}<option value={1e9}>All</option></select></Field></section><Routes /></>}
    {tab === 'data' && <Data />}
    {tab === 'about' && <><p>Dartsscorer {__VERSION__}. Everything stays on this device. There is no account and no server.</p><section><h2>Ratings</h2><p>Elo changes by 80 × (result − expected result) per rated match. Sets start between 1800 and 2800. A lead of 500 points means about a 70 % chance to win, 1000 points about 85 %. Each combination of rules has its own table.</p><p>TOP is the points per visit in all visits that start above 170, so before a finish is possible, in rated matches with straight in. It covers the last {s.topWindow > 1e8 ? '' : s.topWindow.toLocaleString('en-GB') + ' '}scoring darts of a set. Your form on each day is estimated from all sets you threw and taken out. A set starts at the level from your imported list, or at your average, and this start fades as you play. The ± range holds the true value 19 times out of 20 if the model fits. TOP is provisional below 1,000 darts.</p></section><button onClick={() => say('Game on!', 'big')}>Game on!</button></>}
  </Page>
}
