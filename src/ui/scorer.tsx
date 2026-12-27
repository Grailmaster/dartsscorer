import { Fragment, useEffect, useRef, useState } from 'react'
import { get, useStore } from '../data/store'
import * as A from '../data/actions'
import { decidesNext, describe, editDart, replay, type Leg, type MatchState, type Visit } from '../domain/match'
import { advise, canFinish, routes } from '../domain/checkout'
import { label, parseField, points, type Field, type Side } from '../domain/x01'
import { avg3, doublesHit, first9, matchStats, type Agg } from '../domain/stats'
import { SCORING_ABOVE } from '../domain/rating'
import type { MatchDoc } from '../domain/types'
import { driftLabel, useDerived } from './derived'
import { Choice, Dialog, Icon, back, confirm, go, num, pct, run, signed, toast, Field as Labelled } from './common'
import { Board } from './board'
import { ScoreboardSettings } from './settings'
import { LegOverview, SideBySide } from './stats'
import { Flag } from './flag'
import { call, holdOutput, hush, thud } from './caller'
import { murmur, prepareCrowd, quiet, react } from './crowd'
import { murmurFor, reaction } from '../domain/crowd'

const lastVisit = (st: MatchState): Visit | undefined => st.legs.at(-1)?.visits.at(-1)
/** Name for the caller: the spoken alias if the set has one. */
const called = (m: MatchDoc, s: Side) => get().players.find(p => p.id === m.sides[s].playerId)?.alias || m.sides[s].name
function announce(m: MatchDoc) {
  const st = replay(m.rules, m.starter, m.darts), v = lastVisit(st), leg = st.legs.at(-1)
  if (!v || !leg || v.outcome === 'open') return
  const name = (s: Side) => called(m, s)
  if (v.outcome === 'win') {
    const set = !st.over && st.setLegs[0] + st.setLegs[1] === 0 && m.rules.setsToWin > 1
    const inSet = st.legs.filter(l => l.set === leg.set).length
    call.shot(set ? 'set' : `${['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'][inSet - 1] ?? 'next'} leg`, name(v.side), v.side, st.over)
    return
  }
  if (v.outcome === 'bust') call.bust(); else call.score(v.scored)
  const n = st.toThrow
  if (st.opened[n] && canFinish(st.rest[n], 3, m.rules.out)) call.require(name(n), n, st.rest[n])
}
const KEYS = [[1, 2, 3, 4, 5, 6, 7], [8, 9, 10, 11, 12, 13, 14], [15, 16, 17, 18, 19, 20, 25]]

function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null, off = false
    const ask = () => { if (document.visibilityState === 'visible') navigator.wakeLock.request('screen').then(l => { if (off) void l.release(); else lock = l }).catch(() => {}) }
    ask(); document.addEventListener('visibilitychange', ask)
    return () => { off = true; void lock?.release(); document.removeEventListener('visibilitychange', ask) }
  }, [on])
}

export function Scorer({ id }: { id: string }) {
  const d = useDerived()
  const m = useStore(s => s.matches.find(x => x.id === id)), cfg = useStore(s => s.settings), saveError = useStore(s => s.saveError)
  const [sheet, setSheet] = useState<'settings' | 'stats' | 'edit' | null>(null), [board, setBoard] = useState(false), [typed, setTyped] = useState('')
  const [flash, setFlash] = useState(0)
  const begun = useRef(false)
  useWakeLock(cfg.awake)
  const act = async (f: Field) => {
    const before = get().matches.find(x => x.id === id)?.darts.length
    await run(() => A.recordDart(id, f))
    const now = get().matches.find(x => x.id === id)
    if (!now || now.darts.length === before) return
    thud(f === 'M'); if (cfg.vibration) navigator.vibrate?.(12)
    setFlash(n => n + 1); announce(now); react(reaction(now))
  }
  const speaks = cfg.caller !== 'off'
  useEffect(() => {
    if (!speaks) return
    const hold = () => holdOutput(document.visibilityState === 'visible')
    hold(); document.addEventListener('visibilitychange', hold)
    return () => { document.removeEventListener('visibilitychange', hold); holdOutput(false) }
  }, [speaks])
  const moment = cfg.crowd && cfg.crowdMurmur && m?.status === 'live' && !A.waiting(m) ? murmurFor(m) : ''
  useEffect(() => { if (cfg.crowd) prepareCrowd() }, [cfg.crowd])
  useEffect(() => {
    if (!moment || document.visibilityState !== 'visible') return
    const end = murmur(moment === 'start' ? 10 : 12), hidden = () => { if (document.visibilityState !== 'visible') end() }
    document.addEventListener('visibilitychange', hidden)
    return () => { document.removeEventListener('visibilitychange', hidden); end() }
  }, [moment])
  const undo = () => { hush(); quiet(); void run(() => A.undo(id)) }
  useEffect(() => {
    if (begun.current || !m || m.status !== 'live') return
    begun.current = true
    if (!m.darts.length) call.start(called(m, m.starter), m.starter)
    return () => { hush() }
  }, [m])
  useEffect(() => {
    let buf = ''
    const key = (e: KeyboardEvent) => {
      if (e.repeat || document.querySelector('dialog[open]') || (e.target as HTMLElement).tagName === 'INPUT') return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) void run(() => A.redo(id)); else undo(); return }
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'Enter' && buf) { e.preventDefault(); const f = parseField(buf); buf = ''; setTyped(''); if (f) void act(f); else toast('Check the selected field'); return }
      if (e.key === 'Backspace') { buf = buf.slice(0, -1); setTyped(buf) }
      else if (/^[a-z0-9]$/i.test(e.key) && buf.length < 5) { buf += e.key.toUpperCase(); setTyped(buf) }
      else if (e.key === 'Escape') { buf = ''; setTyped('') }
    }
    addEventListener('keydown', key); return () => removeEventListener('keydown', key)
  })
  if (!m) return <div className="page"><p>Match not found.</p><button onClick={() => go('home', true)}>Home</button></div>
  if (m.status !== 'live') { return <div className="page"><p>This match has ended.</p><button className="primary" onClick={() => go('match/' + id, true)}>Show result</button></div> }

  const st = replay(m.rules, m.starter, m.darts), leg = st.legs.at(-1), waiting = A.waiting(m), s = st.toThrow
  const current: Leg | undefined = waiting || (leg && leg.winner !== undefined) ? undefined : leg
  const advice = st.opened[s] || m.rules.in === 'straight' ? advise(st.rest[s], st.dartsLeft, m.rules.out, cfg.favourites) : null
  const hint = cfg.showCheckout && advice ? advice.route[0] : undefined
  const direct = routes(st.rest[s], 1, m.rules.out)[0]?.[0]
  const lean = d.drift.get(m.sides[s].playerId)?.side, drift = cfg.showDrift && lean !== 'centre' && st.rest[s] > SCORING_ABOVE && !waiting && !st.over ? lean : null
  const visits = current?.visits ?? [], round = Math.floor((visits.length - (st.visit ? 1 : 0)) / 2) + 1
  const fresh = !st.visit && visits.length > 0
  /** What a number key means under the chosen multiplier. There is no treble 25. */
  const fieldOf = (n: number): Field | null => n === 25 ? m.mult === 'S' ? 'SB' : m.mult === 'D' ? 'DB' : null : (m.mult + n) as Field
  const leave = async () => { hush(); quiet(); back('home') }

  return <div className={'scorer' + (cfg.animations ? '' : ' still')}>
    <header className="top">
      <button className="icon" aria-label="Pause and exit" onClick={leave}><Icon n="back" /></button>
      <div className="grow"><b>{m.corrects ? 'Correction' : 'In Game'}</b><small>{describe(m.rules)}</small></div>
      <button className="icon" aria-label={board ? 'Use keypad' : 'Use board'} aria-pressed={board} onClick={() => setBoard(!board)}><Icon n="play" /></button>
      <button className="icon" aria-label="Match statistics" onClick={() => setSheet('stats')}><Icon n="chart" /></button>
      <button className="icon" aria-label="Scoreboard settings" onClick={() => setSheet('settings')}><Icon n="gear" /></button>
    </header>
    <section className="score">
      {([0, 1] as const).map(i => {
        const active = s === i && !st.over && !waiting, v = active ? st.visit : [...visits].reverse().find(v => v.side === i && v.outcome !== 'open')
        const a = matchStats(m, cfg.scope === 'leg' ? (leg?.index ?? 0) : undefined)[i], sets = m.rules.setsToWin > 1
        const thrown = visits.filter(v => v.side === i).reduce((n, v) => n + v.darts.length, 0)
        return <div key={i} className={`side p${i + 1}` + (active ? ' active' : '')} aria-current={active || undefined}>
          <div className="who"><small className={'thrown' + (leg?.starter === i ? ' starts' : '')} aria-label={`${thrown} darts thrown in this leg${leg?.starter === i ? ', started the leg' : ''}`}><Icon n="dart" />{thrown}</small><strong className="rest" key={active ? 'a' + flash : 'i'}>{waiting || st.over ? (leg?.winner === i ? 0 : [...(leg?.visits ?? [])].reverse().find(v => v.side === i)?.after ?? m.rules.start) : st.rest[i]}</strong><span className="name"><Flag p={d.byId.get(m.sides[i].playerId)} />{m.sides[i].name}</span></div>
          <div className="throws"><div className="slots">{[0, 1, 2].map(n => <span key={n} className={'cell' + (active && n === (v?.darts.length ?? 0) ? ' now' : '')}>{v?.darts[n] ? label(v.darts[n].f) : ''}</span>)}</div>
            <div className={'cell total' + (v?.outcome === 'bust' ? ' bad' : '')} aria-label="Visit score">{v ? v.outcome === 'bust' ? 'Bust' : v.scored : 0}</div></div>
          <div className="won"><div className="slots"><span className="cell">{sets ? st.setLegs[i] : st.legsWon[i]}<small>{sets ? 'Legs' : st.legsWon[i] === 1 ? 'Leg' : 'Legs'}</small></span>{sets && <span className="cell">{st.setsWon[i]}<small>Sets</small></span>}</div>
            {cfg.showStats && <div className="cell avg"><small>Ø</small>{num(avg3(a), 1)}</div>}</div>
        </div>
      })}
      <div className="history" aria-label="Last visits">{visits.filter(v => v.outcome !== 'open').slice(-5).reverse().map((v, i) => <div key={visits.length - i}><span>{m.sides[v.side].name}</span><span>{v.darts.map(d => label(d.f)).join(' · ')}</span><b>{v.outcome === 'bust' ? 'Bust' : v.scored}</b><span>{v.after}</span></div>)}</div>
    </section>
    <section className="entry">
      <p className={`turn p${s + 1}` + (fresh ? ' switch' : '')}>{saveError ? 'Couldn’t save. Retry or export your data.' : fresh ? `Switch to ${m.sides[s].name}` : `Round ${round}, ${m.sides[s].name} to throw`}</p>
      <div className="keys">
        <div className="tool">
          <div className="route" aria-live="polite">{typed ? <><small>Typed</small><b>{typed}</b></> : cfg.showCheckout && advice ? <><small>{advice.kind === 'checkout' ? 'Checkout' : `Set up ${advice.leaves}`}</small><b>{advice.route.map(label).join('  ')}</b>{advice.alternatives[0] && <small className="alt">or {advice.alternatives.slice(0, 2).map(r => r.map(label).join(' ')).join(' · ')}</small>}</> : drift ? <><small>{driftLabel(d.drift.get(m.sides[s].playerId))}</small><b className="aim">Aim slightly {drift === 'right' ? 'left' : 'right'}</b></> : <b className="sum">{st.visit?.scored ?? 0}</b>}</div>
          <button className="key" aria-label="Edit dart" disabled={!m.darts.length} onClick={() => setSheet('edit')}><Icon n="edit" /></button>
          <button className="key" aria-label="Redo" disabled={!m.redo.length} onClick={() => run(() => A.redo(id))}><Icon n="redo" /></button>
          {cfg.showTarget && <button className={'key target' + (m.target ? ' on' : '')} aria-pressed={!!m.target} disabled={!direct} onClick={() => run(() => A.setTarget(id, m.target ? undefined : hint && routes(st.rest[s], 1, m.rules.out).some(r => r[0] === hint) ? hint : direct))}><small>Aimed at</small>{direct ? label(m.target ?? direct) : '–'}</button>}
        </div>
        {board ? <Board onPick={act} mark={hint} /> : KEYS.map(row => <div key={row[0]}>{row.map(n => { const f = fieldOf(n); return <button key={n} className={'key' + (hint && f === hint ? ' hint' : '')} aria-label={f ? label(f) : undefined} disabled={!f} onClick={() => act(f!)}>{n}</button> })}</div>)}
        <div className="last"><button className={'key' + (hint === 'M' ? ' hint' : '')} aria-label="0, miss" onClick={() => act('M')}>0</button>
          {!board && ([['D', 'Double'], ['T', 'Treble']] as const).map(([k, l]) => <button key={k} aria-pressed={m.mult === k} className={'key mult ' + k + (hint && hint !== 'M' && hint[0] === k && m.mult !== k ? ' hint' : '')} onClick={() => run(() => A.setMult(id, k))}>{l}</button>)}
          <button className="key undo" aria-label="Back, undo the last dart" onClick={undo} disabled={!m.darts.length}>Back</button></div>
      </div>
    </section>
    <aside className="live"><h2>{cfg.scope === 'leg' ? 'This leg' : 'This match'}</h2><Compare m={m} leg={cfg.scope === 'leg' ? leg?.index ?? 0 : undefined} /></aside>
    {(waiting || st.over) && !sheet && <LegDialog m={m} st={st} onUndo={undo} />}
    {sheet === 'stats' && <Dialog title="Match statistics" onClose={() => setSheet(null)}><LegOverview m={m} />{(([a, b]) => <SideBySide names={[m.sides[0].name, m.sides[1].name]} a={a} b={b} match />)(matchStats(m))}</Dialog>}
    {sheet === 'settings' && <Dialog title="Scoreboard Settings" onClose={() => setSheet(null)} actions={<button className="danger ghost" onClick={async () => { setSheet(null); if (await confirm({ title: m.corrects ? 'Discard correction?' : 'Abandon match?', body: m.corrects ? 'The confirmed result stays as it was.' : 'The darts are archived, but nothing counts.', yes: m.corrects ? 'Discard' : 'Abandon', danger: true })) { await run(() => A.abandon(id)); go(m.compId ? 'tournaments/' + m.compId : 'home', true) } }}>{m.corrects ? 'Discard correction' : 'Abandon match'}</button>}><ScoreboardSettings /></Dialog>}
    {sheet === 'edit' && <EditDialog m={m} st={st} onClose={() => setSheet(null)} />}
  </div>
}

type Cmp = [shown: string, value: number | null]
/** The main figures of both sides. The better one is green and bold. High visits are compared per visit, darts thrown not at all. */
export function Compare({ m, leg }: { m: MatchDoc; leg?: number }) {
  const both = matchStats(m, leg), row = (f: (a: Agg) => Cmp[]) => both.map(f) as [Cmp[], Cmp[]]
  const gap = both[0].points - both[1].points, thrown = both[0].visits + both[1].visits > 0
  const rows: [string, [Cmp[], Cmp[]]][] = [
    ['Point difference', [gap, -gap].map((n): Cmp[] => [[thrown ? signed(n) : '—', n]]) as [Cmp[], Cmp[]]],
    ['3-dart average', row(a => [[num(avg3(a)), avg3(a)]])], ['First 9', row(a => [[num(first9(a)), first9(a)]])], ['Doubles hit', row(a => [[pct(doublesHit(a)) + (a.tries ? ` (${a.hits}/${a.tries})` : ''), doublesHit(a)]])],
    ['Best visit', row(a => [[String(a.bestVisit), a.visits ? a.bestVisit : null]])], ['100+ / 140+ / 180', row(a => [2, 4, 6].map((i): Cmp => [String(a.over[i]), a.visits ? a.over[i] / a.visits : null]))],
    ['High finish', row(a => [[a.highOut ? String(a.highOut) : '—', a.highOut]])], ['Darts thrown', row(a => [[String(a.darts), null]])],
  ]
  const cells = (mine: Cmp[], rival: Cmp[]) => mine.map(([t, v], i) => { const w = rival[i][1]; return <Fragment key={i}>{i > 0 && ' / '}{v !== null && w !== null && v > w ? <b className="good">{t}</b> : t}</Fragment> })
  return <table className="compare"><thead><tr><th>{m.sides[0].name}</th><td /><th>{m.sides[1].name}</th></tr></thead><tbody>{rows.map(([l, [x, y]]) => <tr key={l}><td>{cells(x, y)}</td><th>{l}</th><td>{cells(y, x)}</td></tr>)}</tbody></table>
}

function LegDialog({ m, st, onUndo }: { m: MatchDoc; st: MatchState; onUndo: () => void }) {
  const [busy, setBusy] = useState(false)
  const leg = st.legs.filter(l => l.winner !== undefined).at(-1)!, w = leg.winner!, v = leg.visits.at(-1)!
  const setEnd = !st.over && m.rules.setsToWin > 1 && st.setLegs[0] + st.setLegs[1] === 0
  const names = useStore(s => s.matches), impact = st.over && m.corrects ? A.correctionImpact(m) : []
  const tied = !st.over && decidesNext(m.rules, st.setsWon, st.setLegs), drawn = st.over && st.winner === 'draw'
  const [how, setHow] = useState<'bull' | 'order' | 'lots' | 'keep' | 'extra' | 'shootout'>(tied ? 'bull' : 'keep')
  /** The bull-off is open until its winner is tapped, so no other button may go on. */
  const bull = (tied && how === 'bull') || (drawn && how !== 'keep')
  const next = async (first?: Side) => { hush(); const side = first ?? (tied && how === 'lots' ? (crypto.getRandomValues(new Uint8Array(1))[0] & 1) as Side : undefined); await run(() => drawn ? A.settleDraw(m.id, 'extra', first!) : side === undefined ? A.nextLeg(m.id) : A.startDecider(m.id, side)); const n = replay(get().matches.find(x => x.id === m.id)?.rules ?? m.rules, m.starter, m.darts); call.leg((m.rules.setsToWin > 1 ? n.setLegs[0] + n.setLegs[1] : n.legs.length) + 1, called(m, n.toThrow), n.toThrow) }
  const finish = async () => { setBusy(true); const ok = await run(() => A.confirmMatch(m.id)); if (ok) go('match/' + (m.corrects ?? m.id), true); else setBusy(false) }
  const score = m.rules.setsToWin > 1 ? st.over || setEnd ? st.setsWon : st.setLegs : st.legsWon
  return <Dialog title={st.over ? (st.winner === 'draw' ? 'Match drawn' : `${m.sides[st.winner as Side].name} wins ${m.rules.shootout === undefined ? 'the match' : 'on the bull-off'}`) : `${m.sides[w].name} wins the ${setEnd ? 'set' : 'leg'}`}
    actions={<><button onClick={onUndo}><Icon n="undo" />Undo</button>{bull ? null : st.over ? <button className="primary" disabled={busy} autoFocus={!drawn} onClick={finish}>Confirm result</button> : <button className="primary" autoFocus={!tied} onClick={() => next()}>{setEnd ? 'Next set' : 'Next leg'}</button>}</>}>
    <p className="bigscore">{score[0]}<i>:</i>{score[1]}</p>
    <p className="center">Checkout <b className="gold">{v.before}</b> with {v.darts.map(d => label(d.f)).join(' · ')} · {leg.visits.filter(x => x.side === w).reduce((n, x) => n + x.darts.length, 0)} darts</p>
    {tied && <div className="settle"><Choice label="Final leg: who throws first?" value={how} options={[['bull', 'Bull-off'], ['order', 'Usual order'], ['lots', 'Draw lots']]} onChange={setHow} />
      {how === 'order' && <p className="muted">{m.sides[st.toThrow].name} throws first.</p>}</div>}
    {drawn && <div className="settle"><Choice label="How should the draw end?" value={how} options={[['keep', 'Keep the draw'], ['extra', 'One final leg'], ['shootout', 'Bull-off']]} onChange={setHow} />
      {how === 'shootout' && <p className="muted">The closest dart to the bull wins the match. For Elo it stays a draw.</p>}</div>}
    {bull && <div className="settle"><p>{how === 'shootout' ? 'Who won the bull-off?' : 'Throw one dart each at the bull. The closest throws first. Who won?'}</p><div className="actions">{([0, 1] as const).map(i => <button key={i} className="primary" onClick={() => how === 'shootout' ? run(() => A.settleDraw(m.id, 'shootout', i)) : next(i)}>{m.sides[i].name}</button>)}</div></div>}
    {st.over && st.legs.length > 1 && <LegOverview m={m} />}
    <Compare m={m} leg={st.over && st.legs.length > 1 ? undefined : leg.index} />
    {impact.length > 0 && <p className="warn">This changes who went through. {impact.length} later match{impact.length > 1 ? 'es' : ''} will be archived and must be played again: {impact.map(i => { const x = names.find(q => q.id === i); return x ? `${x.sides[0].name} v ${x.sides[1].name}` : '' }).join(', ')}.</p>}
  </Dialog>
}

function EditDialog({ m, st, onClose }: { m: MatchDoc; st: MatchState; onClose: () => void }) {
  const [at, setAt] = useState(m.darts.length - 1), d = m.darts[at], [f, setF] = useState(d.f), [aim, setAim] = useState(d.a ?? '')
  const pick = (i: number) => { setAt(i); setF(m.darts[i].f); setAim(m.darts[i].a ?? '') }
  const patch = { f, a: aim || undefined }, conflict = editDart(m.rules, m.starter, m.darts, at, patch).conflict
  const legs = st.legs.slice(-2)
  const all = ['T', 'D', 'S'].flatMap(k => Array.from({ length: 20 }, (_, i) => k + (20 - i))).concat('DB', 'SB', 'M')
  return <Dialog title="Edit dart" onClose={onClose} actions={<><button onClick={onClose}>Cancel</button><button className={conflict ? 'danger' : 'primary'} onClick={async () => { await run(() => A.applyEdit(m.id, at, patch, conflict > 0)); onClose() }}>{conflict ? `Save and remove ${m.darts.length - at - 1} later darts` : 'Save'}</button></>}>
    <div className="editlist">{legs.map(l => <div key={l.index}><small>Leg {l.index + 1}</small>{l.visits.map((v, i) => <div key={i} className="visit"><span>{m.sides[v.side].name}</span><span className="slots">{v.darts.map(x => <button key={x.index} className={'slot full' + (x.index === at ? ' now' : '')} aria-pressed={x.index === at} onClick={() => pick(x.index)}>{label(x.f)}</button>)}</span><b>{v.outcome === 'bust' ? 'Bust' : v.scored}</b></div>)}</div>)}</div>
    <div className="row2"><Labelled label="Hit"><select value={f} onChange={e => setF(e.target.value)}>{all.map(x => <option key={x} value={x}>{label(x)} ({points(x)})</option>)}</select></Labelled>
      <Labelled label="Aimed at"><select value={aim} onChange={e => setAim(e.target.value)}><option value="">Not recorded</option>{all.filter(x => x !== 'M').map(x => <option key={x} value={x}>{label(x)}</option>)}</select></Labelled></div>
    {conflict > 0 && <p className="warn">This changes whose turn it was for {conflict} later dart{conflict > 1 ? 's' : ''}. They have to be entered again.</p>}
  </Dialog>
}
