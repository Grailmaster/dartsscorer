import { useMemo, useState } from 'react'
import { commit, get, useStore } from '../data/store'
import * as A from '../data/actions'
import type { Player, Setup } from '../domain/types'
import { norm, uid } from '../domain/util'
import { readXlsx, writeXlsx, XLSX_MIME, type Sheet } from '../data/xlsx'
import { addHistory } from '../data/history'
import { guess, guessCols, imported, legacyFacts, plan, unused, TARGETS, TEMPLATE, type Mapping, type RankBy, type Target } from '../data/importList'
import { ranks } from '../domain/moves'
import { Avatar, Choice, Dialog, Empty, Field, Icon, Page, Rank, Tabs, confirm, date, download, go, num, pct, run, signed, toast } from './common'
import { driftLabel, topNote, useDerived } from './derived'
import { facts } from './picker'
import { MatchRow } from './play'
import { avg3, doublesHit, empty, first9, rate2019, streak, trebleRate } from '../domain/stats'
import { ELO_MIDDLE } from '../domain/rating'
import { BRANDS, brandFlag, COUNTRIES, countryName, NO_FLAG } from '../domain/brands'
import type { Drift } from '../domain/drift'
import { LineChart } from './chart'

export function Players() {
  const players = useStore(s => s.players), d = useDerived()
  const [tab, setTab] = useState<'active' | 'inactive' | 'all'>('active'), [q, setQ] = useState(''), [sort, setSort] = useState<'elo' | 'top' | 'drift' | 'name' | 'brand' | 'new'>('elo'), [grid, setGrid] = useState(false)
  const list = useMemo(() => {
    const v = (p: Player) => sort === 'elo' ? -(d.elo.rating.get(p.id) ?? 0) : sort === 'top' ? -(d.top.now.get(p.id)?.value ?? -1) : sort === 'drift' ? (x => x ? x.left - x.right : 0)(d.drift.get(p.id)) : sort === 'new' ? -(p.year ?? 0) : 0
    return players.filter(p => (tab === 'all' || p.active === (tab === 'active')) && (!q || norm([p.name, p.brand, p.model, p.shaft, p.flight, p.notes].join(' ')).includes(norm(q)))).sort((a, b) => v(a) - v(b) || (sort === 'brand' ? (a.brand ?? '~').localeCompare(b.brand ?? '~') : 0) || a.name.localeCompare(b.name))
  }, [players, tab, q, sort, d])
  // Ranks count within the chosen tab, so a search does not change them.
  const byValue = sort === 'elo' || sort === 'top', rank = useMemo(() => ranks(!byValue ? [] : players.flatMap((p): [string, number][] => { const v = sort === 'top' ? d.top.now.get(p.id)?.value : d.elo.rating.get(p.id); return v == null || (tab !== 'all' && p.active !== (tab === 'active')) ? [] : [[p.id, v]] })), [players, tab, sort, byValue, d])
  const paid = list.reduce((n, p) => n + (p.price ?? 0), 0), brands = new Set(list.map(p => p.brand).filter(Boolean)).size
  return <Page title="Collection" actions={<><button onClick={() => go('import')}>Import</button><button className="primary icon" aria-label="Add player" onClick={() => go('player/new')}><Icon n="plus" /></button></>}>
    {players.length ? <>
      <Tabs label="Status" value={tab} options={[['active', `Active ${players.filter(p => p.active).length}`], ['inactive', `Inactive ${players.filter(p => !p.active).length}`], ['all', `All ${players.length}`]]} onChange={setTab} />
      <div className="tools"><label className="search"><Icon n="search" /><input type="search" placeholder="Search sets" value={q} onChange={e => setQ(e.target.value)} aria-label="Search sets" /></label>
        <select aria-label="Sort by" value={sort} onChange={e => setSort(e.target.value as typeof sort)}><option value="elo">Elo</option><option value="top">TOP</option><option value="drift">Drift, right to left</option><option value="name">Name</option><option value="brand">Brand</option><option value="new">Newest year</option></select>
        <button aria-pressed={grid} onClick={() => setGrid(!grid)}>{grid ? 'List' : 'Photos'}</button></div>
      <p className="muted">{list.length} sets · {brands} brands{paid ? ` · €${Math.round(paid).toLocaleString('en-GB')} paid` : ''}</p>
      {grid ? <div className="gallery">{list.map(p => <button key={p.id} onClick={() => go('player/' + p.id)}><Avatar p={p} size={104} /><b>{rank.has(p.id) && `${rank.get(p.id)}. `}{p.name}</b><small>{p.brand}</small></button>)}</div>
        : <ul className="list">{list.map(p => <li key={p.id}><button className={'item' + (p.active ? '' : ' off')} onClick={() => go('player/' + p.id)}>{byValue && <Rank n={rank.get(p.id) ?? null} />}<Avatar p={p} /><span className="grow"><b>{p.name}{p.favourite && ' ★'}</b><small>{[facts(p), driftLabel(d.drift.get(p.id))].filter(Boolean).join(' · ')}</small></span><span className="figures"><b>{sort === 'top' ? num(d.top.now.get(p.id)?.value, 1) : Math.round(d.elo.rating.get(p.id)!)}</b><small>{sort === 'drift' ? driftFigure(d.drift.get(p.id)) : sort === 'top' ? `Elo ${Math.round(d.elo.rating.get(p.id)!)}` : `TOP ${num(d.top.now.get(p.id)?.value, 1)}`}</small></span></button></li>)}</ul>}
      {!list.length && <Empty>No set matches.</Empty>}
    </> : <Empty action={<button className="primary" onClick={() => go('import')}>Import Excel</button>}>Your collection is empty. Import your list or add a set by hand.</Empty>}
  </Page>
}

const FACTS: [keyof Player, string][] = [['brand', 'Brand'], ['model', 'Model'], ['weightG', 'Weight (g)'], ['tungsten', 'Tungsten (%)'], ['lengthMm', 'Length (mm)'], ['diameterMm', 'Diameter (mm)'], ['grip', 'Grip (1 to 5)'], ['shaft', 'Shaft'], ['flight', 'Flight'], ['point', 'Point'], ['year', 'Year'], ['price', 'Price (€)'], ['acquiredOn', 'Acquired on'], ['retiredOn', 'Retired on']]
export function PlayerDetail({ id }: { id: string }) {
  const p = useStore(s => s.players.find(p => p.id === id)), d = useDerived()
  if (!p) return <Page title="Dart set" up="players"><Empty>Set not found.</Empty></Page>
  const a = d.stats.get(id) ?? empty(), whole = d.all.get(id) ?? a, titles = p.legacy?.titles ?? [], t = d.top.now.get(id), ms = d.order.filter(m => m.sides.some(s => s.playerId === id)), hist = d.elo.history.get(id) ?? []
  const rank = [...d.elo.rating].filter(([x]) => d.byId.get(x)?.active).sort((x, y) => y[1] - x[1]).findIndex(([x]) => x === id) + 1
  const retire = async () => {
    const c = A.activeCompsOf(id)
    if (await confirm({ title: `Retire ${p.name}?`, body: <>{c.length ? <p>It is withdrawn from {c.map(x => x.name).join(', ')}. In tables its results no longer count, and in cups the opponent goes through.</p> : <p>It no longer appears when you choose players.</p>}<p>History, Elo and records stay.</p></>, yes: 'Retire player', danger: true })) await run(() => A.retire(id))
  }
  return <Page title={p.name} up="players" actions={<button onClick={() => go(`player/${id}/edit`)}>Edit</button>}>
    <div className="profile"><Avatar p={p} size={96} /><div><p>{[facts({ ...p, tungsten: undefined }), p.tungsten && `${p.tungsten}% tungsten`].filter(Boolean).join(' · ') || 'No details yet'}</p><p className="muted">{p.active ? rank ? `Elo rank ${rank} of active sets` : '' : `Retired${p.retiredOn ? ' ' + date(Date.parse(p.retiredOn)) : ''}`}</p></div></div>
    <div className="tiles four"><div><small>Elo</small><b>{Math.round(d.elo.rating.get(id)!)}</b><small>{hist.length ? `${signed(hist.at(-1)!.after - p.startElo)} since start` : p.eloSource === 'estimated' ? 'Estimated' : 'Start value'}</small></div>
      <div><small>TOP</small><b>{num(t?.value, 1)}</b><small>{topNote(t)}</small></div>
      <div><small>Doubles</small><b>{pct(doublesHit(a), 0)}</b><small>{a.tries ? `${a.hits} of ${a.tries}` : 'No attempts yet'}</small></div>
      <div><small>Won</small><b>{pct(a.played ? a.won / a.played : null, 0)}</b><small>{a.won}–{a.lost}{a.drawn ? `–${a.drawn}` : ''} · streak {streak(a.form).current}</small></div></div>
    {hist.length > 1 && <LineChart title="Elo" series={[{ name: p.name, points: [{ t: p.createdAt, v: p.startElo, note: 'Start' }, ...hist.map(h => ({ t: h.t, v: h.after, note: `v ${d.byId.get(h.opponent)?.name} ${signed(h.delta, 1)}` }))] }]} digits={0} />}
    {(a.played > 0 || whole.old) && <section><h2>Performance</h2>{whole.old && <p className="muted">First 9, treble, 20/19, 180s and best leg start from your Excel list.</p>}<dl className="facts">{([['3-dart average', num(avg3(a))], ['First 9', num(first9(whole))], ['Doubles hit', pct(doublesHit(a))], ['Treble rate', pct(trebleRate(whole))], ['20/19 rate', pct(rate2019(whole))], ['180s', a.over[6] + (whole.old?.n180 ?? 0)], ['High finish', a.highOut || '—'], ['Best leg', a.fewest || whole.old?.fewest ? `${Math.min(a.fewest || Infinity, whole.old?.fewest || Infinity)} darts` : '—']] as const).map(([l, v]) => <div key={l}><dt>{l}</dt><dd>{v}</dd></div>)}</dl><button className="link" onClick={() => go('stats/overview/' + id)}>All statistics<Icon n="arrow" /></button></section>}
    {a.played > 0 && <section><h2>Matches</h2><ul className="list">{ms.slice(-5).reverse().map(m => <li key={m.id}><MatchRow m={m} /></li>)}</ul></section>}
    {d.drift.has(id) && <DriftSection x={d.drift.get(id)!} />}
    {p.legacy && <section><h2>Before this app</h2><dl className="facts">{legacyFacts(p.legacy).map(([l, v]) => <div key={l}><dt>{l}</dt><dd>{v}</dd></div>)}</dl>{titles.length > 0 && <p>{titles.map(x => `Season ${x.season}: ${x.place === 'cup' ? 'cup winner' : ['winner', 'runner-up', 'third'][x.place - 1]}`).join(' · ')}</p>}</section>}
    <section><h2>Set-up</h2><dl className="facts">{FACTS.filter(([k]) => p[k] !== undefined && p[k] !== '').map(([k, l]) => <div key={k}><dt>{l}</dt><dd>{String(p[k])}</dd></div>)}</dl>{p.notes && <p>{p.notes}</p>}
      {p.setups.length > 1 && <ul className="plain">{[...p.setups].reverse().map(s => <li key={s.version}><b>Version {s.version}</b> from {date(Date.parse(s.validFrom))}: {[s.weightG && `${s.weightG} g`, s.shaft, s.flight, s.point].filter(Boolean).join(' · ') || 'no details'}</li>)}</ul>}</section>
    <div className="actions quiet"><button onClick={() => run(() => A.savePlayer({ ...p, favourite: !p.favourite }))}>{p.favourite ? 'Remove favourite' : 'Mark as favourite'}</button>{p.active ? <button className="danger ghost" onClick={retire}>Retire player</button> : <button onClick={() => run(() => A.reactivate(id))}>Reactivate</button>}</div>
  </Page>
}

async function shrink(file: File): Promise<string> {
  const img = await createImageBitmap(file), k = Math.min(1, 900 / Math.max(img.width, img.height)), c = document.createElement('canvas')
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.84)
}
const SETUP: (keyof Setup & keyof Player)[] = ['model', 'weightG', 'shaft', 'flight', 'point']
/** Grip from 1 to 5 in quarter steps: slide for a rough value, tap minus or plus for the exact one. */
function GripInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const n = value === '' ? null : Number(value), step = (d: number) => onChange(String(n === null ? 3 : Math.min(5, Math.max(1, n + d))))
  return <div className="field grip"><span>Grip, from 1 (smooth) to 5 (very grippy)</span><div><button type="button" aria-label="Less grip" disabled={n !== null && n <= 1} onClick={() => step(-0.25)}>−</button>
    <input type="range" aria-label="Grip" aria-valuetext={n === null ? 'Not rated' : String(n)} className={n === null ? 'unset' : ''} min={1} max={5} step={0.25} value={n ?? 3} onChange={e => onChange(e.target.value)} />
    <b>{n === null ? '–' : n.toFixed(2)}</b><button type="button" aria-label="More grip" disabled={n !== null && n >= 5} onClick={() => step(0.25)}>+</button></div>
    {n === null ? <small className="muted">Not rated yet</small> : <button type="button" className="link" onClick={() => onChange('')}>Remove rating</button>}</div>
}
export function PlayerForm({ id }: { id?: string }) {
  const old = useStore(s => s.players.find(p => p.id === id)), d = useDerived()
  const [f, setF] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(old ?? { name: '', startElo: ELO_MIDDLE }).filter(([, v]) => typeof v !== 'object' && v !== undefined).map(([k, v]) => [k, k === 'startElo' ? String(Math.round(Number(v))) : String(v)])))
  const [photo, setPhoto] = useState<string | null>(null), [asNew, setAsNew] = useState(true)
  const brands = useStore(s => s.players).reduce((s, p) => (p.brand ? s.add(p.brand) : s), new Set(BRANDS))
  const played = !!old && d.order.some(m => m.sides.some(s => s.playerId === id)), rated = !!d.elo.history.get(id ?? '')?.length
  const text = (k: string, l: string, type = 'text', more = {}) => <Field label={l}><input type={type} inputMode={type === 'number' ? 'decimal' : undefined} step="any" value={f[k] ?? ''} onChange={e => setF({ ...f, [k]: e.target.value })} {...more} /></Field>
  const n = (k: string) => f[k]?.trim() ? Number(f[k]) : undefined, s = (k: string) => f[k]?.trim() || undefined
  const changed = !!old && SETUP.some(k => String(old[k] ?? '') !== (f[k] ?? '').trim())
  const save = async () => {
    const name = f.name?.trim() ?? ''
    if (!name || name.length > 60) return toast('Enter a name with 1 to 60 characters.')
    if (get().players.some(p => p.id !== id && norm(p.name) === norm(name))) return toast('This name is taken. Add the weight or model to tell the sets apart.')
    const elo = Number(f.startElo); if (!(elo > 0)) return toast('Start Elo must be a positive number.')
    const now = Date.now(), today = new Date().toISOString().slice(0, 10), photoId = photo ? uid() : old?.photoId
    const fields = { brand: s('brand'), model: s('model'), weightG: n('weightG'), tungsten: n('tungsten'), lengthMm: n('lengthMm'), diameterMm: n('diameterMm'), grip: n('grip'), year: n('year'), price: n('price'), flag: s('flag'), shaft: s('shaft'), flight: s('flight'), point: s('point'), notes: s('notes'), alias: s('alias'), acquiredOn: s('acquiredOn') }
    const setup = (version: number, validFrom: string): Setup => ({ version, validFrom, model: fields.model, weightG: fields.weightG, shaft: fields.shaft, flight: fields.flight, point: fields.point })
    const last = old?.setups.at(-1), setups = !old || !last ? [setup(1, today)] : changed ? (played && asNew ? [...old.setups, setup(last.version + 1, today)] : [...old.setups.slice(0, -1), setup(last.version, last.validFrom)]) : old.setups
    const base: Player = old ?? { id: uid(), name, active: true, startElo: elo, eloSource: 'entered', setups, createdAt: now }
    const p: Player = JSON.parse(JSON.stringify({ ...base, ...fields, name, setups, photoId, ...(rated ? {} : { startElo: old && Math.round(old.startElo) === elo ? old.startElo : elo, eloSource: old ? (Math.round(old.startElo) === elo ? old.eloSource : 'entered') : elo === ELO_MIDDLE ? 'estimated' : 'entered' }) }))
    if (await run(() => commit(() => ({ players: [p], ...(photo ? { assets: [{ id: photoId!, mime: 'image/jpeg', data: photo }], removeAssets: old?.photoId ? [old.photoId] : [] } : {}) })))) go('player/' + p.id, true)
  }
  return <Page title={old ? 'Edit dart set' : 'Add player'} up={old ? 'player/' + id : 'players'}>
    <div className="form">
      <div className="profile">{photo ? <img className="photo" src={photo} alt="New" /> : <Avatar p={old} size={96} />}<label className="button">{old?.photoId || photo ? 'Change photo' : 'Add photo'}<input type="file" accept="image/*" hidden onChange={async e => { const x = e.target.files?.[0]; if (x) try { setPhoto(await shrink(x)) } catch { toast('This picture could not be read.') } }} /></label></div>
      {text('name', 'Name', 'text', { maxLength: 60, autoFocus: !old })}
      <div className="row2">{text('brand', 'Brand', 'text', { list: 'brands' })}{text('model', 'Model')}</div><datalist id="brands">{[...brands].sort((a, b) => a.localeCompare(b)).map(b => <option key={b} value={b} />)}</datalist>
      <Field label="Flag"><select value={f.flag ?? ''} onChange={e => setF({ ...f, flag: e.target.value })}><option value="">{brandFlag(f.brand) ? `From the brand: ${countryName(brandFlag(f.brand))}` : 'None known for this brand'}</option><optgroup label="Often used">{COUNTRIES.slice(0, 6).map(([c, n]) => <option key={c} value={c}>{n}</option>)}</optgroup><optgroup label="Others">{COUNTRIES.slice(6).map(([c, n]) => <option key={c} value={c}>{n}</option>)}</optgroup><option value={NO_FLAG}>No flag</option></select></Field>
      <div className="row2">{text('weightG', 'Weight (g)', 'number')}{text('tungsten', 'Tungsten (%)', 'number')}</div>
      <GripInput value={f.grip ?? ''} onChange={v => setF({ ...f, grip: v })} />
      <div className="row2">{text('shaft', 'Shaft')}{text('flight', 'Flight')}</div>
      <div className="row2">{text('point', 'Point')}{text('startElo', rated ? 'Start Elo (fixed)' : 'Start Elo', 'number', { disabled: rated })}</div>
      {played && changed && <Choice label="Equipment has changed" value={asNew ? 'new' : 'fix'} options={[['new', 'New set-up from today'], ['fix', 'Correct a mistake']]} onChange={v => setAsNew(v === 'new')} />}
      <details><summary>More details</summary><div className="form"><div className="row2">{text('lengthMm', 'Length (mm)', 'number')}{text('diameterMm', 'Diameter (mm)', 'number')}</div><div className="row2">{text('year', 'Year', 'number')}{text('price', 'Price (€)', 'number')}</div><div className="row2">{text('acquiredOn', 'Acquired on', 'date')}</div>{text('alias', 'Name for the caller')}<Field label="Notes"><textarea rows={3} value={f.notes ?? ''} onChange={e => setF({ ...f, notes: e.target.value })} /></Field></div></details>
    </div>
    <div className="dock"><button className="primary grow" onClick={save}>Save</button></div>
  </Page>
}

const driftFigure = (x?: Drift) => x ? `${x.right >= x.left ? 'Right' : 'Left'} +${pct(Math.abs(x.right - x.left))}` : '—'
function DriftSection({ x }: { x: Drift }) {
  const list = x.source === 'list', max = Math.max(x.left, x.right, 0.01), aim = x.side === 'right' ? 'left' : 'right'
  const row = (name: string, [l, r]: [number, number]) => l + r > 0 && <p className="muted">Beside {name}: {l} left, {r} right</p>
  return <section><h2>Drift</h2><p>{x.side === 'centre' ? <b>No clear drift. Aim straight.</b> : x.side ? <><b>{driftLabel(x)}.</b> Aim slightly {aim}.</> : <b>Not clear yet.</b>}</p>
    <div className="drift" role="img" aria-label={`Left ${pct(x.left)}, right ${pct(x.right)}`}><b>{pct(x.left)}</b><i><u style={{ width: `${(100 * x.left) / max}%` }} /></i><i><u style={{ width: `${(100 * x.right) / max}%` }} /></i><b>{pct(x.right)}</b><small>Left</small><small>Right</small></div>
    {list ? <p className="muted">From the 5s and 1s in your list. The 1s there include darts at double 1.</p> : <>{row('20 (5 and 1)', x.at20)}{row('19 (7 and 3)', x.at19)}<p className="muted">Share of {x.darts.toLocaleString('en-GB')} scoring darts, without darts at doubles.</p></>}</section>
}

export function ImportPlayers() {
  const existing = useStore(s => s.players), matches = useStore(s => s.matches), played = useMemo(() => new Set(matches.flatMap(m => m.sides.map(x => x.playerId))), [matches]), [sheets, setSheets] = useState<Sheet[] | null>(null), [map, setMap] = useState<Mapping | null>(null), [rank, setRank] = useState<RankBy>('first9'), [only, setOnly] = useState<'all' | 'active'>('all'), [adjust, setAdjust] = useState(false), [busy, setBusy] = useState(false), [show, setShow] = useState(40)
  const choose = (s: Sheet[], m: Mapping) => { setMap(m); setSheets(s); setRank(m.cols.first9 !== undefined && m.cols.hit2019 !== undefined && m.cols.seedRank === undefined ? 'combined' : (['seedRank', 'score', 'first9', 'average'] as const).find(k => m.cols[k] !== undefined) ?? 'none') }
  const load = async (f?: File) => { if (!f) return; await run(async () => { const s = readXlsx(new Uint8Array(await f.arrayBuffer())); const m = guess(s); if (m.cols.name === undefined) setAdjust(true); choose(s, m) }) }
  const now = useMemo(() => Date.now(), []), sheet = sheets && map ? sheets[map.sheet] : null
  const { rows, history } = useMemo(() => addHistory(sheets ?? [], sheet && map && map.cols.name !== undefined ? plan(sheet, map, rank, existing, now, played) : [], existing), [sheets, sheet, map, rank, existing, now, played])
  const filled = useMemo(() => { const c = new Map<string, number>(); for (const r of rows) if (r.player) for (const [l] of imported(r.player)) c.set(l, (c.get(l) ?? 0) + 1); return [...c] }, [rows])
  const use = rows.filter(r => r.player && (only === 'all' || r.player.active || r.status === 'update')), bad = rows.filter(r => r.status === 'error'), fresh = use.filter(r => r.status === 'new')
  const save = async () => { setBusy(true); const ok = await run(() => commit(() => ({ players: use.map(r => r.player!) }))); setBusy(false); if (ok) { toast(`${fresh.length} sets added, ${use.length - fresh.length} updated.`); go('players', true) } }
  return <Page title="Import players" up="players">
    {!sheets || !map ? <Empty action={<div className="actions"><label className="button primary">Choose Excel file<input type="file" hidden accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={e => load(e.target.files?.[0])} /></label><button onClick={() => download(writeXlsx([TEMPLATE]), 'dartsscorer-players.xlsx', XLSX_MIME)}>Download template</button></div>}>Choose your Excel list. The app reads brand, model, weight, measurements, price, shafts, flights, notes, and your figures so far, such as First 9, treble and 20/19 rate. You see everything before it is saved.</Empty> : <>
      <div className="tiles"><div><small>New</small><b>{fresh.length}</b><small>{fresh.filter(r => r.player!.active).length} active</small></div><div><small>Update</small><b>{use.length - fresh.length}</b><small>Matches and status stay</small></div><div><small>Problems</small><b className={bad.length ? 'bad' : ''}>{bad.length}</b><small>Skipped</small></div></div>
      <div className="form"><Field label="Sheet"><select value={map.sheet} onChange={e => { const i = Number(e.target.value), g = guess([sheets[i]]); choose(sheets, { ...g, sheet: i }) }}>{sheets.map((s, i) => <option key={i} value={i}>{s.name}</option>)}</select></Field>
        <Field label="Estimate start Elo from" hint={(rank === 'combined' ? 'First 9 average, with a mild weight for the 20/19 rate. Sets with few darts thrown start closer to the middle. ' : '') + 'Best set 2800, middle 2300, last 1800. Sets that have already played keep their Elo.'}><select value={rank} onChange={e => setRank(e.target.value as RankBy)}>{map.cols.first9 !== undefined && map.cols.hit2019 !== undefined && <option value="combined">First 9 and 20/19 rate</option>}{(['seedRank', 'score', 'first9', 'average'] as const).filter(k => map.cols[k] !== undefined).map(k => <option key={k} value={k}>{String(sheet!.rows[map.header]?.[map.cols[k]!] ?? TARGETS[k])}</option>)}<option value="none">Same for all: 2300</option></select></Field>
        <Choice label="Sets to import" value={only} options={[['all', 'All, with inactive sets'], ['active', 'Active only']]} onChange={setOnly} /></div>
      <button className="link" onClick={() => setAdjust(true)}>{Object.keys(map.cols).length} columns recognised. Adjust</button>
      <section><h2>What is imported</h2><dl className="facts">{filled.map(([l, n]) => <div key={l}><dt>{l}</dt><dd>{n} <small>sets</small></dd></div>)}</dl>{unused(sheet!, map).length > 0 && <p className="muted">Not imported: {unused(sheet!, map).join(', ')}</p>}</section>{history.results + history.legs + history.titles > 0 && <section><h2>History from other sheets</h2><dl className="facts"><div><dt>Cup results</dt><dd>{history.results}</dd></div><div><dt>Short legs</dt><dd>{history.legs}</dd></div><div><dt>Season places and cup wins</dt><dd>{history.titles}</dd></div></dl>{history.missed.length > 0 && <p className="muted">No matching set for: {history.missed.join(', ')}</p>}</section>}<p className="muted">Your statistics start from these figures. A new import replaces them, so nothing counts twice. Leave matches played in this app out of the Excel totals.</p><h2>Sets</h2><p className="muted">Tap a set to see all its values.</p>
      {bad.length > 0 && <ul className="plain bad">{bad.slice(0, 20).map(r => <li key={r.line}>{r.message}</li>)}</ul>}
      <ul className="list">{[...use].sort((a, b) => b.player!.startElo - a.player!.startElo).slice(0, show).map(r => <li key={r.line}><details><summary className={'item' + (r.player!.active ? '' : ' off')}><Avatar p={r.player} /><span className="grow"><b>{r.name}</b><small>{facts(r.player!)}{r.message ? ` · ${r.message}` : ''}</small></span><span className="figures"><b>{Math.round(r.player!.startElo)}</b><small>{r.status === 'new' ? r.player!.active ? 'New' : 'Inactive' : 'Update'}</small></span></summary><dl className="facts">{imported(r.player!).map(([l, v]) => <div key={l}><dt>{l}</dt><dd>{v}</dd></div>)}</dl></details></li>)}</ul>{use.length > show && <button className="link" onClick={() => setShow(use.length)}>Show all {use.length}</button>}
      <div className="dock"><button onClick={() => setSheets(null)}>Other file</button><button className="primary grow" disabled={!use.length || busy} onClick={save}>Import {use.length} sets</button></div>
      {adjust && <Dialog title="Match columns" onClose={() => setAdjust(false)} actions={<button className="primary" onClick={() => setAdjust(false)}>Done</button>}><div className="form"><Field label="Heading row"><input type="number" min={1} value={map.header + 1} onChange={e => { const h = Math.max(0, Number(e.target.value) - 1); setMap({ ...map, header: h, cols: guessCols(sheet!.rows[h] ?? []) }) }} /></Field>{(Object.keys(TARGETS) as Target[]).map(t => <Field key={t} label={TARGETS[t]}><select value={map.cols[t] ?? ''} onChange={e => { const cols = { ...map.cols }; if (e.target.value === '') delete cols[t]; else cols[t] = Number(e.target.value); setMap({ ...map, cols }) }}><option value="">Not used</option>{(sheet!.rows[map.header] ?? []).map((c, i) => c === null || c === '' ? null : <option key={i} value={i}>{String(c)}</option>)}</select></Field>)}</div></Dialog>}
    </>}
  </Page>
}
