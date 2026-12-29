import { useMemo } from 'react'
import { useStore } from '../data/store'
import * as A from '../data/actions'
import { gauntletEstimate, gauntletResults, testedOf } from '../domain/gauntlet'
import { isStandard } from '../domain/match'
import { avg3, matchStats, type Agg } from '../domain/stats'
import type { Competition } from '../domain/types'
import { Avatar, confirm, go, num, run, signed, toast } from './common'
import { Flag } from './flag'
import type { Derived } from './derived'

/** Matches after which taking over the estimate makes sense. */
const ENOUGH = 5
const total = (list: Agg[]) => { const t = { points: 0, avgDarts: 0 }; for (const a of list) { t.points += a.points; t.avgDarts += a.avgDarts } return avg3(t as Agg) }
/** The set under test: its estimated Elo and every match so far. */
export function Gauntlet({ c, d }: { c: Competition; d: Derived }) {
  const id = testedOf(c)!, p = d.byId.get(id), matches = useStore(s => s.matches), rows = useMemo(() => gauntletResults(c), [c])
  const est = useMemo(() => gauntletEstimate(c, matches, d.elo.rating), [c, matches, d])
  const stats = useMemo(() => new Map(matches.filter(m => m.compId === c.id && m.status === 'final').map(m => { const s = matchStats(m), own = m.sides[0].playerId === id; return [m.id, own ? s : [s[1], s[0]]] as const })), [matches, c.id, id])
  const played = rows.filter(r => r.score !== undefined), won = played.filter(r => r.score === 1).length, lost = played.filter(r => r.score === 0).length, drawn = played.length - won - lost
  const counts = c.config.rated && isStandard(c.config.rules), now = d.elo.rating.get(id) ?? 0, all = d.elo.history.get(id)?.length ?? 0, taken = c.config.startBefore !== undefined
  const both = [...stats.values()], mine = total(both.map(x => x[0])), theirs = total(both.map(x => x[1]))
  // A set with a long history of its own needs no estimate from these few matches.
  const offer = counts && played.length >= ENOUGH && played.length * 2 >= all && Math.abs(est.value - now) >= 10
  const adopt = async () => { if (await confirm({ title: `Use ${Math.round(est.value)} as Elo?`, body: <><p>{p?.name} continues from {Math.round(est.value)} instead of {Math.round(now)}. Its start value changes, so the points its opponents won or lost in these matches are calculated again.</p><p>You can undo this here at any time.</p></>, yes: 'Use estimate' }) && await run(() => A.adoptElo(c.id, est.value))) toast('Elo taken over') }
  const undo = async () => { if (await run(() => A.adoptElo(c.id, null))) toast('Back to the calculated Elo') }
  return <>
    <div className="card tested"><Avatar p={p} size={56} /><div><small>Set under test</small><button className="link" onClick={() => go('player/' + id)}>{p?.name}</button></div></div>
    <div className="tiles"><div><small>Estimated Elo</small><b>{played.length ? Math.round(est.value) : '—'}</b><small>{played.length ? `±${Math.round(est.margin)}` : 'After the first match'}</small></div>
      <div><small>Elo now</small><b>{Math.round(now)}</b><small>{taken ? 'From the estimate' : counts ? 'Moves slowly' : 'Not counted here'}</small></div>
      <div><small>Won</small><b>{won}–{lost}{drawn ? `–${drawn}` : ''}</b><small>Ø {num(mine, 1)} v {num(theirs, 1)}</small></div></div>
    {offer && <button className="primary wide" onClick={adopt}>Use {Math.round(est.value)} as Elo</button>}
    {taken && <button className="link" onClick={undo}>Undo: back to the calculated Elo</button>}
    <p className="muted">The estimate compares the scoring in the same matches and adds every win and loss. The true value lies within the range about nine times out of ten. {played.length < 10 ? 'Ten to fifteen matches give a useful value.' : 'More opponents make the range smaller.'}</p>
    <div className="scroll"><table className="standings"><thead><tr><th>#</th><th className="l">Opponent</th><th>Elo</th><th>Legs</th><th title="3-dart average of the set under test and of the opponent">Averages</th><th title="Points scored minus points scored by the opponent">Point<br />diff</th></tr></thead><tbody>{rows.map((r, i) => { const s = stats.get(r.matchId ?? ''); return <tr key={r.fixtureId} className={r.score === undefined ? 'off' : ''}><td>{i + 1}</td><td className="l"><button onClick={() => go(r.matchId ? 'match/' + r.matchId : 'player/' + r.opponent)}><Flag p={d.byId.get(r.opponent)} />{d.byId.get(r.opponent)?.name}</button></td><td>{Math.round(d.elo.rating.get(r.opponent) ?? 0)}</td><td>{r.legs ? <b className={r.score === 1 ? 'good' : r.score === 0 ? 'bad' : ''}>{r.legs.join(':')}</b> : '—'}</td><td>{s ? `${num(avg3(s[0]), 1)} v ${num(avg3(s[1]), 1)}` : '—'}</td><td>{r.points === undefined ? '—' : signed(r.points)}</td></tr> })}</tbody></table></div></>
}
