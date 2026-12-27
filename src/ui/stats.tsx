import { Fragment, useMemo, useState } from 'react'
import { useStore } from '../data/store'
import { avg3, share, BINS, collect, doublesHit, empty, first12, first9, legRecords, numberRate, OVER, rate2019, streak, trebleRate, matchStats, type Agg } from '../domain/stats'
import { moves, past, ranks, type Move } from '../domain/moves'
import { gripLink } from '../domain/drift'
import { topTable } from '../domain/rating'
import { poolOf, replay } from '../domain/match'
import { label, type Field as BoardField } from '../domain/x01'
import type { MatchDoc } from '../domain/types'
import { Avatar, Choice, Empty, Field, Page, Rank, Tabs, date, go, num, pct, signed } from './common'
import { topNote, useDerived, type Derived } from './derived'
import { eloTable } from '../domain/rating'
import { LineChart, type Series } from './chart'
import { Board, ORDER } from './board'

interface Metric { key: string; label: string; group: string; get: (a: Agg) => number | null; show: (v: number | null) => string; low?: boolean; n?: (a: Agg) => string }
/** Figures that describe a set but are neither good nor bad, so no side is marked as better. */
const NEUTRAL = /^(played|won|legsP|legsW|streak|points|darts|ton|n\d+)$/
const r = (a: number, b: number) => (b ? a / b : null), int = (v: number | null) => v === null || v === 0 ? v === 0 ? '0' : '—' : String(Math.round(v))
const M = (group: string, key: string, label: string, get: Metric['get'], show: Metric['show'] = int, n?: Metric['n'], low?: boolean): Metric => ({ group, key, label, get, show, n, low })
const count = (n: number) => n.toLocaleString('en-GB')
const played = (a: Agg) => a.played + (a.old?.played ?? 0), won = (a: Agg) => a.won + (a.old?.won ?? 0), legsWon = (a: Agg) => a.legsW + (a.old?.legsW ?? 0), legs = (a: Agg) => legsWon(a) + a.legsL + (a.old?.legsL ?? 0)
/** Whether a figure includes values from the Excel list. */
const fromList = (key: string, a: Agg) => !!a.old && (/^(played|won|winrate|legsP|legsW|legrate)$/.test(key) ? a.old.played > 0 : key === 'f9' ? !!a.old.f9 : key === 'bestVisit' ? a.old.n180 > 0 : key === 'fewest' ? a.old.fewest > 0 : key === 'r2019' ? a.old.r2019 > 0 : key === 'treble' ? a.old.trebles > 0 : key === 'n1' ? a.old.ones > 0 : key === 'n5' ? a.old.fives > 0 : /^(o180|darts)$/.test(key) && a.old.darts > 0)
/** Visits behind a count of high visits. The list knows only its 180s. */
const visits = (key: string, a: Agg) => a.visits + (key === 'o180' ? (a.old?.darts ?? 0) / 3 : 0)
export const METRICS: Metric[] = [
  M('Results', 'played', 'Matches played', played), M('Results', 'won', 'Matches won', won), M('Results', 'winrate', 'Win rate', a => r(won(a), played(a)), pct, a => `${won(a)} of ${played(a)}`),
  M('Results', 'legsP', 'Legs played', legs), M('Results', 'legsW', 'Legs won', legsWon), M('Results', 'legrate', 'Leg win rate', a => r(legsWon(a), legs(a)), pct, a => `${legsWon(a)} of ${legs(a)}`), M('Results', 'streak', 'Longest winning run', a => streak(a.form).longestWin),
  M('Throw advantage', 'holds', 'Legs held', a => r(a.holds, a.starts), pct, a => `${a.holds} of ${a.starts} own starts`), M('Throw advantage', 'breaks', 'Legs broken', a => r(a.breaks, a.oppStarts), pct, a => `${a.breaks} of ${a.oppStarts} rival starts`), M('Throw advantage', 'decider', 'Deciding legs won', a => r(a.decW, a.decW + a.decL), pct, a => `${a.decW} of ${a.decW + a.decL}`),
  M('Scoring', 'avg', '3-dart average', avg3, v => num(v), a => `${a.points} points, ${a.avgDarts} darts (a bust counts as three)`), M('Scoring', 'f9', 'First 9 average', first9, v => num(v), a => fromList('f9', a) ? `${count(a.old!.darts)} darts in Excel, ${count(a.darts)} here` : `${a.f9Darts / 9} legs without a bust`), M('Scoring', 'f12', 'First 12 average', first12, v => num(v), a => `${a.f12Darts / 12} legs`),
  M('Scoring', 'points', 'Points scored', a => a.points, v => (v ?? 0).toLocaleString('en-GB')),
  M('Scoring', 'bestVisit', 'Best visit', a => (a.old?.n180 ? 180 : a.bestVisit) || null), M('Scoring', 'bestLeg', 'Best leg average', a => a.bestLeg || null, v => num(v)), M('Scoring', 'bestMatch', 'Best match average', a => a.bestMatch || null, v => num(v)), M('Scoring', 'dpl', 'Darts per won leg', a => r(a.winDarts, a.legsW), v => num(v, 1), undefined, true), M('Scoring', 'fewest', 'Shortest leg (darts)', a => Math.min(a.fewest || Infinity, a.old?.fewest || Infinity), v => v === null || !Number.isFinite(v) ? '—' : String(v), undefined, true),
  M('Finishing', 'doubles', 'Doubles hit', doublesHit, pct, a => `${a.hits} of ${a.tries} darts at a double${a.guessedVisits ? '. Misses are judged from the score left' : ''}`), M('Finishing', 'cov', 'Checkout visits won', a => r(a.coWon, a.coOpp), pct, a => `${a.coWon} of ${a.coOpp} chances`), M('Finishing', 'high', 'High finish', a => a.highOut || null), M('Finishing', 'ton', '100+ checkouts', a => a.outs100), M('Finishing', 'busts', 'Bust rate', a => r(a.busts, a.visits), pct, a => `${a.busts} of ${a.visits} visits`, true),
  ...OVER.map((o, i) => M('High visits', 'o' + o, o === 180 ? '180s' : `${o}+ visits`, a => a.over[i] + (o === 180 ? a.old?.n180 ?? 0 : 0), int, a => { const n = visits('o' + o, a); return n ? `${((100 * (a.over[i] + (o === 180 ? a.old?.n180 ?? 0 : 0))) / n).toFixed(o === 180 ? 2 : 1)} per 100 visits` : '' })),
  M('Fields', 'r2019', '20/19 rate', rate2019, pct), M('Fields', 't2019', 'T20/T19 rate', a => share(a, f => f === 'T20' || f === 'T19'), pct), M('Fields', 'treble', 'Treble rate', trebleRate, pct), M('Fields', 'miss', 'Miss rate', a => share(a, f => f === 'M'), pct, undefined, true), M('Fields', 'bull', 'Bull and 25 rate', a => share(a, f => f === 'SB' || f === 'DB'), pct), M('Fields', 'darts', 'Darts thrown', a => a.darts + (a.old?.darts ?? 0), v => count(v ?? 0)), M('Fields', 'aim', 'Hits on recorded targets', a => r(a.aimedHit, a.aimed), pct, a => `${a.aimedHit} of ${a.aimed} aimed darts`),
  ...Array.from({ length: 20 }, (_, i) => M('Numbers', 'n' + (i + 1), `${i + 1} rate`, a => numberRate(a, i + 1), pct)),
]
const GROUPS = [...new Set(METRICS.map(m => m.group))]

interface Filter { days: number; comp: string; rival: string; pool: string; brand: string }
const NONE: Filter = { days: 0, comp: '', rival: '', pool: '', brand: '' }
function Filters({ f, set, d, rival }: { f: Filter; set: (f: Filter) => void; d: Derived; rival?: boolean }) {
  const comps = useStore(s => s.comps), pools = [...new Set(d.order.map(m => poolOf(m.rules)))], n = Object.values(f).filter(Boolean).length
  return <details className="filters"><summary>Filters{n ? ` · ${n} active` : ''}</summary><div className="row2">
    <Field label="Period"><select value={f.days} onChange={e => set({ ...f, days: +e.target.value })}><option value={0}>All time</option><option value={30}>30 days</option><option value={90}>90 days</option><option value={365}>365 days</option></select></Field>
    <Field label="Tournament"><select value={f.comp} onChange={e => set({ ...f, comp: e.target.value })}><option value="">All matches</option><option value="none">Friendlies</option>{comps.map(c => <option key={c.id} value={c.id}>{c.name}{c.season ? ` S${c.season}` : ''}</option>)}</select></Field>
    <Field label="Rules"><select value={f.pool} onChange={e => set({ ...f, pool: e.target.value })}><option value="">All rules</option>{pools.map(p => <option key={p}>{p}</option>)}</select></Field>
    {rival ? <Field label="Opponent"><select value={f.rival} onChange={e => set({ ...f, rival: e.target.value })}><option value="">All opponents</option>{[...d.stats.keys()].map(id => <option key={id} value={id}>{d.byId.get(id)?.name}</option>)}</select></Field>
      : <Field label="Brand"><select value={f.brand} onChange={e => set({ ...f, brand: e.target.value })}><option value="">All brands</option>{[...new Set([...d.byId.values()].map(p => p.brand).filter(Boolean))].sort().map(b => <option key={b}>{b}</option>)}</select></Field>}
  </div>{n > 0 && <button className="link" onClick={() => set(NONE)}>Clear filters</button>}</details>
}
const pick = (ms: MatchDoc[], f: Filter) => { const from = f.days ? Date.now() - f.days * 864e5 : 0; return ms.filter(m => m.finishedAt! >= from && (!f.comp || (f.comp === 'none' ? !m.compId : m.compId === f.comp)) && (!f.pool || poolOf(m.rules) === f.pool) && (!f.rival || m.sides.some(s => s.playerId === f.rival))) }

const Excel = () => <em className="badge list">Excel</em>
/** All figures for one set. */
export function StatBlock({ a }: { a: Agg }) {
  const max = Math.max(...a.bins, 1), [scoring, setScoring] = useState(false), fields = scoring ? a.scoringFields : a.fields, top = Math.max(...Object.values(fields), 1), total = Object.values(fields).reduce((x, y) => x + y, 0)
  const dbl = Object.entries(a.doubles).sort((x, y) => y[1][1] - x[1][1])
  const heat = (f: BoardField) => { const n = fields[f] ?? 0; return n ? 0.12 + 0.88 * (n / top) : 0 }
  return <>{a.old && <p className="muted">Figures marked Excel start from your list, and new matches are added. Matches and legs in Excel are cup results only, because most league tables there list no losses. All other figures count matches in this app only.</p>}{GROUPS.filter(g => g !== 'Numbers').map(g => <section key={g}><h2>{g}</h2><dl className="facts wide">{METRICS.filter(m => m.group === g).map(m => <div key={m.key}><dt>{m.label}{m.n && <small>{m.n(a)}</small>}</dt><dd>{m.show(m.get(a))}{fromList(m.key, a) && <Excel />}</dd></div>)}</dl>
    {g === 'High visits' && a.visits > 0 && <div className="bars" role="img" aria-label="Visits by score">{BINS.map((b, i) => <div key={b} title={`${b}: ${a.bins[i]} visits`}><span>{b}</span><i style={{ width: `${(100 * a.bins[i]) / max}%` }} /><b>{a.bins[i]}</b></div>)}</div>}
    {g === 'Finishing' && dbl.length > 0 && <table className="mini"><thead><tr><th>Double</th><th>Hit</th><th>Attempts</th><th>Rate</th></tr></thead><tbody>{dbl.map(([f, [h, n]]) => <tr key={f}><td>{label(f)}</td><td>{h}</td><td>{n}</td><td>{pct(h / n, 0)}</td></tr>)}</tbody></table>}
    {g === 'Fields' && total > 0 && <><Choice label="Darts" value={scoring ? 's' : 'a'} options={[['a', 'All'], ['s', 'Scoring phase']]} onChange={v => setScoring(v === 's')} /><Board heat={heat} title={f => `${label(f)}: ${fields[f] ?? 0} hits (${pct((fields[f] ?? 0) / total)})`} /><p className="muted">Brighter means more hits. The app knows the segment, not the exact point.</p><details><summary>Hits as a table</summary><div className="scroll"><table className="mini"><thead><tr><th>No.</th><th>Single</th><th>Double</th><th>Treble</th></tr></thead><tbody>{[...ORDER].sort((x, y) => y - x).map(n => <tr key={n}><td>{n}</td>{['S', 'D', 'T'].map(k => <td key={k}>{fields[k + n] ?? 0}</td>)}</tr>)}<tr><td>Bull</td><td>{fields.SB ?? 0}</td><td>{fields.DB ?? 0}</td><td>–</td></tr><tr><td>Miss</td><td>{fields.M ?? 0}</td><td /><td /></tr></tbody></table></div></details></>}
  </section>)}</>
}
/** Value used to decide which side is better. Counts are compared per visit, so more matches are no advantage. */
const worth = (m: Metric, a: Agg) => m.group === 'High visits' ? r(m.get(a) ?? 0, visits(m.key, a)) : Number.isFinite(m.get(a)) ? m.get(a) : null
/** Every figure of two sides next to each other. The better one is marked where better has a meaning. */
export function SideBySide({ names, a, b, match }: { names: [string, string]; a: Agg; b: Agg; /** One match only, so results over many matches are left out. */ match?: boolean }) {
  return <table className="sides"><thead><tr><th className="l">Better value marked</th>{names.map((n, i) => <th key={i}>{n}</th>)}</tr></thead>{GROUPS.map(g => <tbody key={g}><tr className="group"><th colSpan={3} className="l">{g}</th></tr>
    {METRICS.filter(m => m.group === g && !(match && /^(played|won|winrate|streak|bestMatch)$/.test(m.key))).map(m => { const x = worth(m, a), y = worth(m, b), best = NEUTRAL.test(m.key) || x === null || y === null || x === y ? -1 : (x > y) !== !!m.low ? 0 : 1; return <Fragment key={m.key}><tr><td className="l">{m.label}</td>{[a, b].map((s, i) => <td key={i} className={best === i ? 'best' : ''}>{m.show(m.get(s))}{m.group === 'High visits' && visits(m.key, s) > 0 && <small>{pct((m.get(s) ?? 0) / visits(m.key, s), m.key === 'o180' ? 2 : 1)}</small>}{fromList(m.key, s) && <Excel />}</td>)}</tr>{match && m.key === 'points' && <tr><td className="l">Point difference</td>{[a.points - b.points, b.points - a.points].map((n, i) => <td key={i} className={n > 0 ? 'best' : ''}>{signed(n)}</td>)}</tr>}</Fragment> })}</tbody>)}</table>
}
/** Each leg at a glance: darts, average, and the checkout or the points left. */
export function LegOverview({ m }: { m: MatchDoc }) {
  const legs = replay(m.rules, m.starter, m.darts).legs.filter(l => l.winner !== undefined)
  if (!legs.length) return null
  return <><div className="scroll"><table className="legs"><thead><tr><th className="l">Leg</th>{legs.map(l => <th key={l.index}>{m.rules.setsToWin > 1 ? `S${l.set + 1} L${legs.filter(x => x.set === l.set && x.index <= l.index).length}` : l.index + 1}</th>)}</tr></thead><tbody>{([0, 1] as const).map(s => <tr key={s}><th className="l">{m.sides[s].name}</th>{legs.map(l => { const v = l.visits.filter(x => x.side === s), a = matchStats(m, l.index)[s], won = l.winner === s; return <td key={l.index} className={won ? 'won' : ''}><b>{v.reduce((n, x) => n + x.darts.length, 0)}</b><small>Ø {num(avg3(a), 1)}</small><small>{won ? `out ${v.at(-1)!.before}` : `left ${v.at(-1)?.after ?? m.rules.start}`}</small></td> })}</tr>)}</tbody></table></div><p className="muted">Large: darts thrown. “Out” is the checkout, “left” the points still open.</p></>
}
/** Sets with any figures, the most used first. */
const byUse = (d: Derived) => [...d.all].sort(([, x], [, y]) => y.played - x.played || (y.old?.darts ?? 0) - (x.old?.darts ?? 0)).map(([id]) => id)
function SideTab({ d, all, first }: { d: Derived; all: Map<string, Agg>; first: string }) {
  const played = byUse(d), [ids, setIds] = useState<[string, string]>([first, played.find(x => x !== first) ?? first])
  const options = played.map(id => d.byId.get(id)).filter(p => !!p).sort((a, b) => a.name.localeCompare(b.name))
  return <><div className="row2">{([0, 1] as const).map(i => <Field key={i} label={`Set ${i + 1}`}><select value={ids[i]} onChange={e => setIds(i ? [ids[0], e.target.value] : [e.target.value, ids[1]])}>{options.filter(p => p.id !== ids[1 - i]).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>)}</div>
    <SideBySide names={[d.byId.get(ids[0])?.name ?? '', d.byId.get(ids[1])?.name ?? '']} a={all.get(ids[0]) ?? empty()} b={all.get(ids[1]) ?? empty()} /></>
}
/** Rank change next to a rank: an arrow with a number, so that it does not depend on colour. */
function MoveMark({ m }: { m?: Move }) {
  if (m === undefined || m === 0) return null
  if (m === 'new') return <small className="move new">New</small>
  const n = Math.abs(m), up = m > 0
  return <small className={'move ' + (up ? 'up' : 'down')} role="img" aria-label={`${up ? 'Up' : 'Down'} ${n} ${n === 1 ? 'rank' : 'ranks'}`}>{up ? '▲' : '▼'}{n}</small>
}
function Table({ d, matches, compId, brand, old }: { d: Derived; matches: MatchDoc[]; compId?: string; brand?: string; /** Start from the Excel figures. */ old?: boolean }) {
  const [view, setView] = useState<'elo' | 'top' | 'custom'>(compId ? 'custom' : 'elo'), [key, setKey] = useState('avg'), [activeOnly, setActive] = useState(false), [asc, setAsc] = useState(false), [min, setMin] = useState(0)
  const pools = [...new Set([poolOf({ start: 501, in: 'straight', out: 'double', legsToWin: 1, setsToWin: 1 }), ...d.order.filter(m => m.rated).map(m => poolOf(m.rules))])], [pool, setPool] = useState(pools[0])
  const stats = useMemo(() => old ? d.all : collect(matches), [matches, old, d]), window = useStore(s => s.settings.topWindow), whole = matches.length === d.order.length, t = useMemo(() => whole ? d.top.now : topTable([...d.byId.values()], matches, window, false).now, [d, matches, window, whole]), elo = useMemo(() => eloTable([...d.byId.values()], d.order, pool), [d, pool]), met = METRICS.find(m => m.key === key)!
  const rows = useMemo(() => {
    const all = [...d.byId.values()].filter(p => (!activeOnly || p.active) && (!brand || p.brand === brand) && ((view === 'elo' && !compId) || (view === 'top' && t.get(p.id)?.value != null) || (view === 'custom' && !!stats.get(p.id) && (stats.get(p.id)!.played > 0 || fromList(key, stats.get(p.id)!))) || (stats.get(p.id)?.played ?? 0) > 0) && (stats.has(p.id) ? legs(stats.get(p.id)!) : 0) >= min)
    const list = all.map(p => { const x = t.get(p.id); const v = view === 'elo' ? elo.rating.get(p.id)! : view === 'top' ? x?.value ?? null : (x => x !== null && Number.isFinite(x) ? x : null)(met.get(stats.get(p.id)!)); const n = view === 'elo' ? elo.history.get(p.id)?.length ?? 0 : view === 'top' ? x?.darts ?? 0 : played(stats.get(p.id)!); return { p, v, n, ranked: view !== 'top' || (x?.value ?? null) !== null, top: x } })
    const dir = (view === 'custom' && met.low ? 1 : -1) * (asc ? -1 : 1)
    list.sort((a, b) => Number(b.ranked) - Number(a.ranked) || Number(a.v === null) - Number(b.v === null) || dir * ((a.v ?? 0) - (b.v ?? 0)) || b.n - a.n || a.p.name.localeCompare(b.p.name))
    // The best set stays number 1 when the order is reversed.
    const low = view === 'custom' && met.low, rank = ranks(list.flatMap((x): [string, number][] => x.v === null || !x.ranked ? [] : [[x.p.id, low ? -x.v : x.v]]))
    return list.map(x => ({ ...x, rank: rank.get(x.p.id) ?? null }))
  }, [d, stats, t, elo, view, met, key, activeOnly, asc, min, brand, compId])
  const [since, setSince] = useState<'30' | '91' | 'season'>('91'), [today] = useState(() => Date.now()), season = useStore(s => s.comps.filter(c => c.mode === 'league').reduce((n, c) => Math.max(n, c.createdAt), 0))
  const then = useMemo(() => view === 'custom' || compId || (view === 'top' && !whole) ? null : past([...d.byId.values()], d.order, since === 'season' ? season : today - +since * 864e5), [d, view, compId, whole, since, season, today])
  const before = useMemo(() => { if (!then) return null; if (view === 'elo') return eloTable(then.players, then.matches, pool).rating; return new Map([...topTable(then.players, then.matches, window).now].map(([id, x]) => [id, x.value])) }, [then, view, pool, window])
  const moved = useMemo(() => { if (!before) return new Map<string, Move>(); const now = new Map(rows.map(x => [x.p.id, x.ranked ? x.v : null])); return moves([...now.keys()], id => now.get(id), id => before.get(id)) }, [rows, before])
  return <>{!compId && <Choice label="Table" value={view} options={[['elo', 'Elo'], ['top', 'TOP'], ['custom', 'Custom']]} onChange={setView} />}
    <div className="tools">{view === 'custom' && <select aria-label="Statistic" value={key} onChange={e => { setKey(e.target.value); setAsc(false) }}>{GROUPS.map(g => <optgroup key={g} label={g}>{METRICS.filter(m => m.group === g).map(m => <option key={m.key} value={m.key}>{m.label}</option>)}</optgroup>)}</select>}
      {view === 'elo' && pools.length > 1 && <select aria-label="Rating pool" value={pool} onChange={e => setPool(e.target.value)}>{pools.map(p => <option key={p}>{p}</option>)}</select>}
      <select aria-label="Minimum legs" value={min} onChange={e => setMin(+e.target.value)}>{[0, 10, 30, 100].map(n => <option key={n} value={n}>{n ? `${n}+ legs` : 'Any number of legs'}</option>)}</select>
      {!compId && <button aria-pressed={activeOnly} onClick={() => setActive(!activeOnly)}>Active only</button>}<button className="flip" onClick={() => setAsc(!asc)} aria-label="Reverse order">{asc ? '↑' : '↓'}</button></div>
    {view === 'top' && <p className="muted">TOP is points per visit while scoring, corrected for your form on the day. Doubles do not count. Sets whose ± ranges overlap may be equally good.</p>}
    {then && <div className="tools since"><span className="muted grow">Arrows: ranks gained or lost since {then.start ? `your first match on ${date(then.at)}` : date(then.at)}.</span><select aria-label="Compare ranks with" value={since} onChange={e => setSince(e.target.value as typeof since)}><option value="30">1 month ago</option><option value="91">3 months ago</option>{season > 0 && <option value="season">Season start</option>}</select></div>}
    <ol className="ranking">{rows.slice(0, 300).map(x => <li key={x.p.id}><button className={'item' + (x.ranked ? '' : ' pending')} onClick={() => go('stats/overview/' + x.p.id)}><Rank n={x.rank}><MoveMark m={moved.get(x.p.id)} /></Rank><Avatar p={x.p} size={34} /><span className="grow"><b>{x.p.name}</b><small>{!x.p.active && <em className="badge">Retired</em>}{view === 'top' ? topNote(x.top) + (stats.get(x.p.id)?.tries ? ` · doubles ${pct(doublesHit(stats.get(x.p.id)!), 0)}` : '') : view === 'elo' && !x.n && x.p.eloSource === 'estimated' ? 'Estimated' : view === 'custom' && met.group !== 'Results' && fromList(key, stats.get(x.p.id)!) && stats.get(x.p.id)!.old!.darts ? `${count(stats.get(x.p.id)!.old!.darts + stats.get(x.p.id)!.darts)} darts · incl. Excel` : `${x.n} ${x.n === 1 ? 'match' : 'matches'}${view === 'custom' && fromList(key, stats.get(x.p.id)!) ? ' · incl. Excel' : ''}`}</small></span><b className="value">{view === 'elo' ? Math.round(x.v!) : view === 'top' ? num(x.v, 1) : met.show(x.v)}</b></button></li>)}</ol>
    {!rows.length && <Empty>No results yet.</Empty>}</>
}
function Records({ d, matches, old }: { d: Derived; matches: MatchDoc[]; old?: boolean }) {
  const [best, setBest] = useState(false), [show, setShow] = useState(50), comps = useStore(s => s.comps), players = useMemo(() => old ? [...d.byId.values()] : [], [d, old]), list = useMemo(() => legRecords(matches, best, players), [matches, best, players])
  const most = useMemo(() => old ? [...d.all].map(([id, a]) => ({ id, n: a.over[6] + (a.old?.n180 ?? 0), excel: !!a.old?.n180 })).filter(x => x.n).sort((a, b) => b.n - a.n || (d.byId.get(a.id)?.name ?? '').localeCompare(d.byId.get(b.id)?.name ?? '')) : [], [d, old])
  const seasons = useMemo(() => { const m = new Map<number, Map<string | number, string>>(); for (const p of players) for (const t of p.legacy?.titles ?? []) { const s = m.get(t.season) ?? new Map(); m.set(t.season, s.set(t.place, p.name)) } return [...m].sort((a, b) => a[0] - b[0]) }, [players])
  return <><h2>Darts per leg</h2><Choice label="Show" value={best ? 'b' : 'a'} options={[['a', '16 darts or fewer'], ['b', 'Best leg of each set']]} onChange={v => setBest(v === 'b')} />
    {list.length ? <ol className="ranking">{list.slice(0, show).map((x, i) => <li key={i}><button className="item" onClick={() => go(x.old ? 'stats/overview/' + x.playerId : 'match/' + x.matchId)}><Rank n={x.rank} /><b className="value gold">{x.darts}</b><span className="grow"><b>{d.byId.get(x.playerId)?.name}</b><small>{x.old ? 'From your Excel list' : <>v {d.byId.get(x.opponentId)?.name} · checkout {x.checkout} · {date(x.t)}{x.compId ? ` · ${comps.find(c => c.id === x.compId)?.name}` : ''}</>}</small></span></button></li>)}</ol> : <Empty>Won 501 legs in 16 darts or fewer appear here.</Empty>}
    {list.length > show && <button className="link" onClick={() => setShow(list.length)}>Show all {list.length}</button>}
    {most.length > 0 && <section><h2>Most 180s</h2><ol className="ranking">{most.slice(0, 10).map(x => <li key={x.id}><button className="item" onClick={() => go('stats/overview/' + x.id)}><Rank n={most.findIndex(y => y.n === x.n) + 1} /><Avatar p={d.byId.get(x.id)} size={34} /><span className="grow"><b>{d.byId.get(x.id)?.name}</b>{x.excel && <small>Incl. Excel</small>}</span><b className="value">{x.n}</b></button></li>)}</ol></section>}
    {seasons.length > 0 && <section><h2>Earlier seasons</h2><div className="scroll"><table className="mini"><thead><tr><th>Season</th><th>Winner</th><th>Runner-up</th><th>Third</th><th>Cup</th></tr></thead><tbody>{seasons.map(([n, s]) => <tr key={n}><td>{n}</td>{[1, 2, 3, 'cup'].map(k => <td key={k}>{s.get(k) ?? '–'}</td>)}</tr>)}</tbody></table></div></section>}</>
}
export function StatsPanel({ compId }: { compId: string }) {
  const d = useDerived(), ms = useMemo(() => d.order.filter(m => m.compId === compId), [d, compId]), c = useStore(s => s.comps.find(x => x.id === compId))
  const window = useStore(s => s.settings.topWindow), t = useMemo(() => topTable([...d.byId.values()], ms, window, false).now, [d, ms, window])
  if (!ms.length) return <Empty>Statistics appear after the first confirmed match.</Empty>
  const moved = [...d.elo.history].map(([id, h]) => [id, h.filter(x => x.compId === compId).reduce((n, x) => n + x.delta, 0)] as const).filter(([, v]) => v).sort((a, b) => b[1] - a[1])
  return <><Table d={d} matches={ms} compId={compId} />{moved.length > 0 && <section><h2>Elo in this tournament</h2><div className="scroll"><table className="mini"><thead><tr><th>Set</th><th>At entry</th><th>Change</th><th>TOP here</th></tr></thead><tbody>{moved.map(([id, v]) => <tr key={id}><td>{d.byId.get(id)?.name}</td><td>{Math.round(c?.entries.find(e => e.id === id)?.elo ?? 0)}</td><td>{(v > 0 ? '+' : '') + v.toFixed(1)}</td><td>{num(t.get(id)?.value, 1)}</td></tr>)}</tbody></table></div></section>}<Records d={d} matches={ms} /></>
}

export function Stats({ tab = 'tables', id }: { tab?: string; id?: string }) {
  const d = useDerived(), [f, setF] = useState<Filter>(NONE), ms = useMemo(() => pick(d.order, f), [d, f]), old = !f.days && !f.comp && !f.rival && !f.pool, all = useMemo(() => old ? d.all : collect(ms), [d, ms, old])
  const T = [['tables', 'All-time tables'], ['overview', 'By set'], ['compare', 'Side by side'], ['records', 'Records'], ['progress', 'Progress'], ['h2h', 'Head to head'], ['me', 'All sets']] as const
  const first = id ?? byUse(d)[0], who = <Field label="Dart set"><select value={first} onChange={e => go(`stats/${tab}/${e.target.value}`, true)}>{[...d.byId.values()].filter(p => (tab === 'progress' ? d.stats : d.all).has(p.id) || p.id === first).sort((a, b) => a.name.localeCompare(b.name)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
  const mine = useMemo(() => { if (tab !== 'me') return empty(); const a = empty(); for (const x of collect(ms).values()) for (const k of ['points', 'avgDarts'] as const) a[k] += x[k]; return a }, [tab, ms])
  return <Page title="Statistics"><Tabs label="Statistics" value={tab as typeof T[number][0]} options={T} onChange={v => go('stats/' + v, true)} />
    {tab !== 'progress' && <Filters f={f} set={setF} d={d} rival={tab === 'overview'} />}
    {!old && ['tables', 'overview', 'compare', 'records', 'h2h'].includes(tab) && [...d.all.values()].some(a => a.old) && <p className="muted">Your Excel figures have no dates or rules, so they are left out while a filter is on.</p>}
    {tab === 'tables' && <Table d={d} matches={ms} brand={f.brand} old={old} />}
    {tab === 'records' && <Records d={d} matches={ms} old={old} />}
    {tab === 'overview' && (first ? <>{who}<StatBlock key={first} a={all.get(first) ?? empty()} /></> : <Empty>Play a match to see statistics.</Empty>)}
    {tab === 'compare' && (d.all.size > 1 && first ? <SideTab d={d} all={all} first={first} /> : <Empty>Play a match to compare two sets.</Empty>)}
    {tab === 'h2h' && (first ? <>{who}<HeadToHead id={first} ms={ms} d={d} old={old} /></> : <Empty>Play a match to see statistics.</Empty>)}
    {tab === 'me' && <>{mine.avgDarts ? <Thrower ms={ms} /> : <Empty>Play a match to see your form.</Empty>}<GripAndDrift d={d} /></>}
    {tab === 'progress' && <Progress d={d} first={d.stats.has(first ?? '') ? first : [...d.stats.keys()][0]} />}
  </Page>
}
function HeadToHead({ id, ms, d, old }: { id: string; ms: MatchDoc[]; d: Derived; old?: boolean }) {
  const rows = new Map<string, { w: number; d: number; l: number; lf: number; la: number }>()
  for (const m of ms) { const i = m.sides.findIndex(s => s.playerId === id); if (i < 0) continue; const a = matchStats(m)[i], o = m.sides[1 - i].playerId, x = rows.get(o) ?? { w: 0, d: 0, l: 0, lf: 0, la: 0 }; rows.set(o, { w: x.w + a.won, d: x.d + a.drawn, l: x.l + a.lost, lf: x.lf + a.legsW, la: x.la + a.legsL }) }
  const cup = old ? d.byId.get(id)?.legacy?.cup ?? [] : []
  for (const c of cup) { const x = rows.get(c.rival) ?? { w: 0, d: 0, l: 0, lf: 0, la: 0 }, w = c.legs[0] > c.legs[1]; rows.set(c.rival, { ...x, w: x.w + +w, l: x.l + +!w, lf: x.lf + c.legs[0], la: x.la + c.legs[1] }) }
  return rows.size ? <>{cup.length > 0 && <p className="muted">Includes {cup.length} cup {cup.length === 1 ? 'result' : 'results'} from your Excel list.</p>}<div className="scroll"><table className="mini"><thead><tr><th>Opponent</th><th>Won</th><th>Drawn</th><th>Lost</th><th>Legs</th></tr></thead><tbody>{[...rows].sort((a, b) => b[1].w + b[1].l - a[1].w - a[1].l).map(([o, x]) => <tr key={o}><td>{d.byId.get(o)?.name}</td><td>{x.w}</td><td>{x.d}</td><td>{x.l}</td><td>{x.lf}:{x.la}</td></tr>)}</tbody></table></div></> : <Empty>No results for this set yet.</Empty>
}
/** Your own form, over all sets. The mean Elo of a closed pool cannot show this. */
function Thrower({ ms }: { ms: MatchDoc[] }) {
  const byDay = useMemo(() => { const m = new Map<string, Agg[]>(); for (const x of ms) { const k = new Date(x.finishedAt!).toISOString().slice(0, 10); m.set(k, [...(m.get(k) ?? []), ...matchStats(x)]) } return m }, [ms])
  const line = (f: (n: number, dn: number, a: Agg[]) => number | null) => [...byDay].map(([k, a]) => ({ t: Date.parse(k), v: f(0, 0, a) })).filter((p): p is { t: number; v: number } => p.v !== null)
  const sum = (a: Agg[], k: 'points' | 'avgDarts' | 'f9' | 'f9Darts' | 'hits' | 'tries') => a.reduce((n, x) => n + x[k], 0)
  return <><p className="muted">Your own form with all sets together, per playing day.</p><LineChart title="First 9 average" by="date" series={[{ name: 'All sets', points: line((_, __, a) => r(3 * sum(a, 'f9'), sum(a, 'f9Darts'))) }]} /><LineChart title="3-dart average" by="date" series={[{ name: 'All sets', points: line((_, __, a) => r(3 * sum(a, 'points'), sum(a, 'avgDarts'))) }]} /><LineChart title="Doubles hit (%)" by="date" series={[{ name: 'All sets', points: line((_, __, a) => { const x = r(sum(a, 'hits'), sum(a, 'tries')); return x === null ? null : 100 * x }) }]} /></>
}
/** Does a stronger grip pull the dart to one side? One point per set. */
function GripAndDrift({ d }: { d: Derived }) {
  const x = gripLink([...d.byId.values()], d.drift), side = (v: number) => `${pct(Math.abs(v))} ${v >= 0 ? 'right' : 'left'}`
  return <section><h2>Grip and drift</h2><p>{x.verdict === 'few' ? `Rate the grip of at least 10 sets, from at least three whole levels, to see whether grip changes your drift. Usable so far: ${x.sets}.`
    : x.verdict === 'none' ? 'No clear link between grip and drift so far.' : <><b>A stronger grip goes with more drift to the {x.verdict}.</b> Each full grip level moves {pct(Math.abs(x.slope!))} of your darts, give or take {pct(x.margin)}.</>}</p>
    {x.rows.length > 0 && <div className="scroll"><table className="mini"><thead><tr><th>Grip</th><th>Sets</th><th>Mean drift</th><th>Lean left</th><th>Lean right</th></tr></thead><tbody>{x.rows.map(r => <tr key={r.grip}><td>{r.grip === 5 ? 5 : `${r.grip}–${r.grip + 0.75}`}</td><td>{r.sets}</td><td>{side(r.drift)}</td><td>{r.left}</td><td>{r.right}</td></tr>)}</tbody></table></div>}</section>
}
function Progress({ d, first }: { d: Derived; first?: string }) {
  // A slot keeps its colour when another set is removed.
  const [ids, setIds] = useState<(string | undefined)[]>([first, undefined, undefined, undefined]), [by, setBy] = useState<'match' | 'date'>('match'), [days, setDays] = useState(0), [extra, setExtra] = useState('r2019')
  if (!first) return <Empty>Play a match to see progress.</Empty>
  const from = days ? Date.now() - days * 864e5 : 0, chosen = ids.map((id, slot) => ({ id, slot })).filter((x): x is { id: string; slot: number } => !!x.id)
  const build = (f: (m: MatchDoc[], id: string) => Series['points']) => chosen.map(x => ({ name: d.byId.get(x.id)?.name ?? '', points: f(d.order.filter(m => m.sides.some(s => s.playerId === x.id)), x.id).filter(p => p.t >= from) }))
  const per = (f: (a: Agg) => number | null) => build((ms, id) => ms.flatMap(m => { const i = m.sides.findIndex(s => s.playerId === id), v = f(matchStats(m)[i]); return v === null ? [] : [{ t: m.finishedAt!, v, note: `v ${m.sides[1 - i].name}` }] }))
  const elo = build((_, id) => (d.elo.history.get(id) ?? []).map(h => ({ t: h.t, v: h.after, note: `v ${d.byId.get(h.opponent)?.name}` })))
  const top = build((_, id) => d.top.history(id).flatMap(h => h.top.value === null ? [] : [{ t: h.t, v: h.top.value, note: topNote(h.top) }]))
  const slots = chosen.map(x => x.slot), more = METRICS.find(m => m.key === extra)!, share100 = more.show === pct
  return <><div className="row2">{ids.map((id, i) => <Field key={i} label={`Set ${i + 1}`}><select value={id ?? ''} onChange={e => setIds(ids.map((x, j) => j === i ? e.target.value || undefined : x))}><option value="">None</option>{[...d.stats.keys()].filter(x => x === id || !ids.includes(x)).map(x => <option key={x} value={x}>{d.byId.get(x)?.name}</option>)}</select></Field>)}</div>
    <div className="row2"><Choice label="Axis" value={by} options={[['match', 'Match'], ['date', 'Date']]} onChange={setBy} /><Choice label="Range" value={days} options={[[30, '30d'], [90, '90d'], [365, '1y'], [0, 'All']]} onChange={setDays} /></div>
    <LineChart title="Elo" series={elo} digits={0} by={by} slots={slots} /><LineChart title="TOP" series={top} by={by} slots={slots} /><LineChart title="First 9 average" series={per(first9)} by={by} slots={slots} /><LineChart title="3-dart average" series={per(avg3)} by={by} slots={slots} /><LineChart title="Doubles hit (%)" series={per(a => { const x = doublesHit(a); return x === null ? null : x * 100 })} by={by} slots={slots} />
    <Field label="Another statistic"><select value={extra} onChange={e => setExtra(e.target.value)}>{GROUPS.filter(g => g !== 'Results').map(g => <optgroup key={g} label={g}>{METRICS.filter(m => m.group === g).map(m => <option key={m.key} value={m.key}>{m.label}</option>)}</optgroup>)}</select></Field><LineChart title={more.label + (share100 ? ' (%)' : '')} series={per(a => { const v = more.get(a); return v === null ? null : share100 ? v * 100 : v })} by={by} slots={slots} /></>
}
