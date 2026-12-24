import { useState } from 'react'
import { get, useStore } from '../data/store'
import * as A from '../data/actions'
import { describe, poolOf, replay, type Rules } from '../domain/match'
import { allFixtures, fixtureTitle } from '../domain/competition'
import { canDraw } from '../domain/swiss'
import { legRecords, matchStats } from '../domain/stats'
import type { Competition, Fixture, MatchDoc } from '../domain/types'
import type { Side } from '../domain/x01'
import { label } from '../domain/x01'
import { Avatar, Dialog, Empty, Icon, Page, Tabs, Toggle, confirm, date, go, num, run, signed } from './common'
import { facts, PlayerPicker } from './picker'
import { RulesRows } from './rules'
import { useDerived } from './derived'
import { Compare } from './scorer'
import { LegOverview, SideBySide } from './stats'
import { Flag } from './flag'
import { useSync } from '../data/sync'
import { Arch } from './board'

/** The next open fixture whose two players are known. */
export const nextFixture = (c: Competition, division?: number): Fixture | undefined =>
  c.stages.filter(s => division === undefined || s.division === division || s.division === undefined).flatMap(s => s.fixtures).filter(f => !f.outcome && !f.cancelled && f.a && f.b).sort((a, b) => a.round - b.round)[0]
export async function playFixture(c: Competition, f: Fixture) {
  const live = A.liveMatch(get().matches)
  if (live) { if (live.fixtureId === f.id && live.compId === c.id) go('scorer/' + live.id); else await clash(live); return }
  const id = await run(() => A.startMatch({ a: f.a!, b: f.b!, rules: f.rules ?? c.config.rules, starter: f.starter, rated: c.config.rated, comp: c, fixtureId: f.id }))
  if (id) go('scorer/' + id)
}
async function clash(live: MatchDoc) {
  if (await confirm({ title: 'A match is still in progress', body: `${live.sides[0].name} v ${live.sides[1].name}. Finish it first, or abandon it from the scoreboard settings.`, yes: 'Resume match' })) go('scorer/' + live.id)
}
const line = (m: MatchDoc) => { const s = replay(m.rules, m.starter, m.darts); return m.rules.setsToWin > 1 ? s.setsWon.join('–') : s.legsWon.join('–') }
export const MatchRow = ({ m }: { m: MatchDoc }) => <button className="item" onClick={() => go('match/' + m.id)}><span className="grow"><b>{m.sides[0].name} <i className="pts">{line(m)}</i> {m.sides[1].name}</b><small>{m.status === 'void' ? 'Void · ' : m.status === 'abandoned' ? 'Abandoned · ' : ''}{date(m.finishedAt ?? m.createdAt)} · {describe(m.rules)}</small></span></button>

export function Home() {
  const live = useStore(s => A.liveMatch(s.matches)), players = useStore(s => s.players), comps = useStore(s => s.comps), meta = useStore(s => s.meta), d = useDerived()
  const running = comps.filter(c => c.status === 'active' && !c.archived).sort((a, b) => b.createdAt - a.createdAt), last = d.order.slice(-3).reverse()
  const cloud = useSync(), synced = !!cloud.at && Date.now() - cloud.at < 7 * 864e5
  const stale = !synced && meta.revision > (meta.backedUpRevision ?? 0) + 1 && Date.now() - (meta.backedUpAt ?? Math.min(...players.map(p => p.createdAt), Date.now())) > 7 * 864e5
  return <div className="page home"><div className="hero"><Arch /><h1>Dartsscorer</h1><p>{players.length ? `${players.filter(p => p.active).length} active dart sets` : 'Your sets. Your board. Your seasons.'}</p>
    <button className="icon gear" aria-label="Settings" onClick={() => go('settings')}><Icon n="gear" /></button></div>
    {!players.length ? <Empty action={<div className="actions"><button className="primary" onClick={() => go('import')}>Import Excel</button><button onClick={() => go('player/new')}>Add player</button></div>}>Add two dart sets to start a match.</Empty> : <>
      {live && <button className="card resume" onClick={() => go('scorer/' + live.id)}><small>Resume match</small><Rest m={live} /></button>}
      {running.map(c => { const f = nextFixture(c); return <div key={c.id} className="card"><button className="link" onClick={() => go('tournaments/' + c.id)}>{c.name}{c.season ? ` · Season ${c.season}` : ''}<Icon n="arrow" /></button>{f ? <><p className="versus"><b><Flag p={d.byId.get(f.a!)} />{d.byId.get(f.a!)?.name}</b><i>v</i><b><Flag p={d.byId.get(f.b!)} />{d.byId.get(f.b!)?.name}</b></p><small>{fixtureTitle(c, f)}</small>{!live && <button className="primary wide" onClick={() => playFixture(c, f)}>Play next fixture</button>}</> : <p className="muted">{c.mode === 'league' && !c.closed ? 'All matches played. Close the regular season.' : canDraw(c) ? 'Round finished. Draw the next round.' : 'No match is ready.'}</p>}</div> })}
      <div className="actions"><button className={live || running.length ? '' : 'primary'} onClick={() => go('play')}>Quick match</button><button onClick={() => go('tournaments/new')}>New tournament</button></div>
      {cloud.target && cloud.on && cloud.error && !/^No connection/.test(cloud.error) && <div className="card warnbox"><p>Sync has stopped. {cloud.error}</p><button onClick={() => go('settings/sync')}>Open sync settings</button></div>}
      {stale && <div className="card warnbox"><p>Some changes are not backed up. A backup protects your seasons if this phone is lost.</p><button onClick={() => go('settings/data')}>Back up now</button></div>}
      {last.length > 0 && <section><h2>Last results</h2><ul className="list">{last.map(m => <li key={m.id}><MatchRow m={m} /></li>)}</ul></section>}
    </>}
  </div>
}
function Rest({ m }: { m: MatchDoc }) { const s = replay(m.rules, m.starter, m.darts); return <span className="versus">{([0, 1] as const).map(i => <span key={i} className={s.toThrow === i ? 'on' : ''}><b>{m.sides[i].name}</b><strong>{s.rest[i]}</strong><small>{s.legsWon[i]} legs</small></span>)}</span> }

export function NewGame({ preset }: { preset?: [string, string, number] }) {
  const cfg = useStore(s => s.settings), players = useStore(s => s.players), live = useStore(s => A.liveMatch(s.matches))
  const ok = (id?: string) => players.some(p => p.id === id && p.active) ? id : undefined
  const [ids, setIds] = useState<(string | undefined)[]>(() => (preset ? [preset[0], preset[1]] : cfg.lastPlayers).map(ok).concat(undefined, undefined).slice(0, 2))
  const [rules, setRules] = useState<Rules>(cfg.lastRules), [rated, setRated] = useState(cfg.lastRated), [starter, setStarter] = useState<'random' | 'first' | 'second'>(preset ? (preset[2] ? 'second' : 'first') : 'random')
  const [slot, setSlot] = useState<number | null>(null), [bull, setBull] = useState(false)
  const start = async (first: Side) => { const id = await run(() => A.startMatch({ a: ids[0]!, b: ids[1]!, rules, starter: first, rated })); if (id) go('scorer/' + id, true) }
  const begin = () => { if (live) { void clash(live); return } void start(starter === 'random' ? (crypto.getRandomValues(new Uint8Array(1))[0] & 1) as Side : starter === 'second' ? 1 : 0) }
  const full = ids[0] && ids[1]
  return <Page title="New Game">
    <div className="card sheet"><div className="line"><span>Player</span><label className="check"><input type="checkbox" checked={starter === 'random'} onChange={e => setStarter(e.target.checked ? 'random' : 'first')} />Random order</label></div>
      {ids.map((id, i) => { const p = players.find(p => p.id === id); return p && <div key={i} className="line player"><button className="grow" aria-label={`Change ${p.name}`} onClick={() => setSlot(i)}><Avatar p={p} size={40} /><span className="grow"><b>{p.name}</b><small>{facts(p)}</small></span></button>
        {starter !== 'random' && <button className={'first' + ((starter === 'first' ? 0 : 1) === i ? ' on' : '')} aria-pressed={(starter === 'first' ? 0 : 1) === i} onClick={() => setStarter(i ? 'second' : 'first')}>Starts</button>}
        <button className="icon" aria-label={`Remove ${p.name}`} onClick={() => setIds(x => x.map((v, j) => j === i ? undefined : v))}><Icon n="close" /></button></div> })}
      {!full && <button onClick={() => setSlot(ids[0] ? 1 : 0)}>Add player</button>}</div>
    <div className="card sheet"><RulesRows r={rules} onChange={setRules}><Toggle label="Rated" hint={`Counts for Elo in ${poolOf(rules)}`} value={rated} onChange={setRated} /></RulesRows></div>
    <div className="dock"><button onClick={() => setBull(true)} disabled={!full}>Bull-up</button><button className="primary grow" disabled={!full} onClick={begin}>{full ? 'Start Game' : ids[0] || ids[1] ? 'Add a second player' : 'Add two players'}</button></div>
    {slot !== null && <Dialog title="Choose a dart set" onClose={() => setSlot(null)}><PlayerPicker selected={[]} exclude={ids.filter((_, i) => i !== slot).filter(Boolean) as string[]} onToggle={id => { setIds(x => x.map((v, i) => i === slot ? id : v)); setSlot(null) }} /></Dialog>}
    {bull && <Dialog title="Who won the bull-up?" onClose={() => setBull(false)} actions={<>{([0, 1] as const).map(i => <button key={i} className="primary grow" onClick={() => { setBull(false); if (live) void clash(live); else void start(i) }}>{players.find(p => p.id === ids[i])?.name}</button>)}</>}><p>The winner throws first in the opening leg.</p></Dialog>}
  </Page>
}

const settled = (m: MatchDoc) => m.rules.shootout !== undefined ? ` · Bull-off won by ${m.sides[m.rules.shootout].name}` : m.rules.extra !== undefined ? ' · Decided in an extra leg' : ''
export function MatchReport({ id }: { id: string }) {
  const m = useStore(s => s.matches.find(x => x.id === id)), comp = useStore(s => s.comps.find(c => c.id === m?.compId)), d = useDerived()
  const [leg, setLeg] = useState(0), [view, setView] = useState<'legs' | 'stats' | 'throws'>('legs')
  if (!m) return <Page title="Match" up="home"><Empty>Match not found.</Empty></Page>
  const st = replay(m.rules, m.starter, m.darts), next = comp && nextFixture(comp)
  const elo = m.sides.map(s => d.elo.history.get(s.playerId)?.find(h => h.matchId === id)), l = st.legs[leg]
  const rec = m.status === 'final' ? legRecords([m]) : []
  const isVoid = m.status !== 'final'
  const voidIt = async () => { const n = A.voidImpact(m); if (await confirm({ title: 'Void this result?', body: `It no longer counts for Elo, TOP and records.${comp ? ' The fixture has to be played again.' : ''}${n ? ` ${n} later match${n > 1 ? 'es' : ''} will be archived too.` : ''}`, yes: 'Void result', danger: true })) await run(() => A.voidMatch(id)) }
  return <Page title={isVoid ? m.status === 'void' ? 'Void result' : 'Abandoned match' : 'Result'} up={comp ? 'tournaments/' + comp.id : 'home'}>
    <div className="card result"><small>{comp ? `${comp.name} · ` : ''}{date(m.finishedAt ?? m.createdAt)}</small>
      <div className="final">{([0, 1] as const).map(i => <div key={i} className={st.winner === i ? 'won' : ''}><Avatar p={d.byId.get(m.sides[i].playerId)} size={56} /><button className="link" onClick={() => go('player/' + m.sides[i].playerId)}>{m.sides[i].name}</button><strong>{(m.rules.setsToWin > 1 ? st.setsWon : st.legsWon)[i]}</strong>
        {elo[i] && <small>Elo {Math.round(elo[i]!.after)} <b className={elo[i]!.delta >= 0 ? 'good' : 'bad'}>{signed(elo[i]!.delta, 1)}</b></small>}<small>TOP {num(d.top.now.get(m.sides[i].playerId)?.value, 1)}</small></div>)}</div>
      <small>{describe(m.rules)}{settled(m)}{m.rated ? '' : ' · Unrated'}{m.revision > 1 ? ' · Corrected' : ''}</small></div>
    {rec.map(r => <p key={r.leg} className="gold center">{r.darts}-dart leg by {d.byId.get(r.playerId)?.name}</p>)}
    <div className="actions">{comp && next && <button className="primary" onClick={() => playFixture(comp, next)}>Next: {d.byId.get(next.a!)?.name} v {d.byId.get(next.b!)?.name}</button>}{comp ? <button onClick={() => go('tournaments/' + comp.id)}>Show tournament</button> : <button className="primary" onClick={() => go(`play/${m.sides[0].playerId}/${m.sides[1].playerId}/${m.starter ? 0 : 1}`)}>Rematch</button>}</div>
    <Tabs label="Match" value={view} options={[['legs', 'Summary'], ['stats', 'All statistics'], ['throws', 'Throws']]} onChange={setView} />
    {view === 'legs' && <><LegOverview m={m} /><Compare m={m} /></>}
    {view === 'stats' && (([a, b]) => <SideBySide names={[m.sides[0].name, m.sides[1].name]} a={a} b={b} match />)(matchStats(m))}
    {view === 'throws' && st.legs.length > 0 && <section><div className="tabs">{st.legs.map(x => <button key={x.index} aria-selected={x.index === leg} role="tab" onClick={() => setLeg(x.index)}>{m.rules.setsToWin > 1 ? `S${x.set + 1} ` : ''}Leg {x.index + 1}</button>)}</div>
      <table className="throws-table"><tbody>{l?.visits.map((v, i) => <tr key={i} className={v.outcome}><td>{m.sides[v.side].name}</td><td>{v.darts.map(x => label(x.f)).join(' · ')}</td><td>{v.outcome === 'bust' ? 'Bust' : v.scored}</td><td>{v.after}</td></tr>)}</tbody></table></section>}
    {!isVoid && <div className="actions quiet"><button onClick={async () => { const n = await run(() => A.correctMatch(id)); if (n) go('scorer/' + n) }}>Correct result</button><button className="danger ghost" onClick={voidIt}>Void result</button></div>}
  </Page>
}
export const openCount = (c: Competition) => { const f = allFixtures(c).filter(f => !f.cancelled && f.outcome?.kind !== 'bye'); return [f.filter(x => x.outcome).length, f.length] as const }
