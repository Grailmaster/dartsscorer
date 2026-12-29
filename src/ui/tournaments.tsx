import { useMemo, useState } from 'react'
import { commit, get, useStore } from '../data/store'
import * as A from '../data/actions'
import { addEntry, autoField, champion, closeSeason, createCompetition, entryOptions, fixtureTitle, nextRound, nextSeason, plannedMatches, roundName, withdraw, type EntryOption, type Seeded } from '../domain/competition'
import { canDraw, drawRound, lastRound, swissRounds, swissStage, swissTable } from '../domain/swiss'
import { standings, zone } from '../domain/league'
import { pointDiffs } from '../domain/pointdiff'
import { describe, legRange, replay, type Rules } from '../domain/match'
import { quantile } from '../domain/util'
import type { CompConfig, Competition, Fixture } from '../domain/types'
import { Avatar, Choice, Dialog, Empty, Field, Icon, Page, Stepper, Tabs, Toggle, confirm, date, duration, go, run, signed, toast } from './common'
import { useDerived, type Derived } from './derived'
import { nextFixture, openCount, playFixture } from './play'
import { PlayerPicker } from './picker'
import { RulesForm } from './rules'
import { StatsPanel } from './stats'
import { Flag } from './flag'
import { Gauntlet } from './gauntlet'
import { Arch } from './board'

const MODES = { league: 'League', roundrobin: 'Round Robin', cup: 'Cup', swiss: 'Swiss', gauntlet: 'Gauntlet' } as const
export function Tournaments() {
  const comps = useStore(s => s.comps), d = useDerived(), [manage, setManage] = useState<string | null>(null)
  const row = (c: Competition) => { const [x, n] = openCount(c), w = champion(c), title = c.name + (c.season ? ` · Season ${c.season}` : ''); return <li key={c.id} className="managed"><button className="item" onClick={() => go('tournaments/' + c.id)}><span className="grow"><b>{title}</b><small>{MODES[c.mode]} · {c.entries.length} sets · {w ? `Won by ${d.byId.get(w)?.name}` : `${x} of ${n} played`}</small><progress max={n} value={x} /></span></button><button className="icon" aria-label={`Archive or delete ${title}`} onClick={() => setManage(c.id)}><Icon n="more" /></button></li> }
  const sorted = [...comps].sort((a, b) => b.createdAt - a.createdAt), run = sorted.filter(c => !c.archived), kept = sorted.filter(c => c.archived), managed = comps.find(c => c.id === manage)
  return <Page title="Tournaments" actions={<button className="primary" onClick={() => go('tournaments/new')}>New tournament</button>}>
    {!run.length && <Empty action={<button className="primary" onClick={() => go('tournaments/new')}>New tournament</button>}>{kept.length ? 'All your tournaments are in the archive.' : 'No tournaments yet. Start a league, a cup, a Swiss tournament or a round robin, or test one set in a gauntlet.'}</Empty>}
    {run.some(c => c.status === 'active') && <section><h2>In progress</h2><ul className="list">{run.filter(c => c.status === 'active').map(row)}</ul></section>}
    {run.some(c => c.status === 'completed') && <section><h2>Completed</h2><ul className="list">{run.filter(c => c.status === 'completed').map(row)}</ul></section>}
    {kept.length > 0 && <details className="archive"><summary>Archive ({kept.length})</summary><ul className="list">{kept.map(row)}</ul></details>}
    {managed && <Manage key={managed.id} c={managed} onClose={() => setManage(null)} />}
  </Page>
}
/** Archive, bring back or delete one tournament. */
function Manage({ c, onClose, onDeleted }: { c: Competition; onClose: () => void; onDeleted?: () => void }) {
  const [sure, setSure] = useState(false), matches = useStore(s => s.matches).filter(m => m.compId === c.id), played = matches.filter(m => m.status === 'final').length, live = matches.some(m => m.status === 'live'), next = useStore(s => s.comps.find(x => x.parentId === c.id))
  const title = c.name + (c.season ? ` · Season ${c.season}` : '')
  const archive = async () => { onClose(); if (await run(() => A.archiveComp(c.id, !c.archived))) toast(c.archived ? 'Back in the list' : 'Moved to the archive') }
  const remove = async () => { onClose(); if (await run(() => A.deleteComp(c.id))) { toast('Tournament deleted'); onDeleted?.() } }
  if (sure) return <Dialog title="Delete this tournament?" onClose={onClose} actions={<>{!c.archived && <button onClick={archive}>Archive instead</button>}<button className="danger" onClick={remove}>Delete{played ? ` with ${played} ${played === 1 ? 'match' : 'matches'}` : ''}</button></>}>
    <p><b>{title}</b></p><p>{played ? `Its ${played} played ${played === 1 ? 'match is' : 'matches are'} deleted too. Elo, TOP, statistics and records are calculated again without ${played === 1 ? 'it' : 'them'}.` : 'Nothing has been played in it.'}{live ? ' The match in progress is deleted as well.' : ''}</p>
    {next && <p>Season {next.season} stays as it is.</p>}<p className="warn">This cannot be undone. It also applies to your other devices with sync.</p></Dialog>
  return <Dialog title={title} onClose={onClose}><div className="manage"><button onClick={archive}>{c.archived ? 'Bring back' : 'Archive'}</button><p className="muted">{c.archived ? 'Shows it in the list again.' : 'Takes it out of the list. Its matches still count for Elo, TOP and statistics, and you can bring it back.'}</p>
    <button className="danger ghost" onClick={() => setSure(true)}>Delete</button><p className="muted">Removes the tournament and all its matches for good.</p></div></Dialog>
}

const seeded = (ids: string[], d: Derived): Seeded[] => ids.map(id => ({ id, name: d.byId.get(id)!.name, elo: d.elo.rating.get(id)! }))
/** Median minutes per confirmed leg, with the change of sides, or the value from the settings. */
function legMinutes(d: Derived, fallback: number): number {
  const t = d.order.flatMap(m => replay(m.rules, m.starter, m.darts).legs.map((l, i, all) => { const a = l.visits[0].darts[0].t, b = all[i + 1]?.visits[0].darts[0].t ?? l.visits.at(-1)!.darts.at(-1)!.t; return (b - a) / 60000 })).filter(x => x > 0.5 && x < 20).sort((a, b) => a - b)
  return t.length >= 10 ? quantile(t, 0.5) : fallback
}
const LADDER: Record<number, number> = { 0: 3, 64: 4, 32: 5, 16: 6, 8: 7, 4: 9, 2: 11 }
export function NewTournament() {
  const d = useDerived(), active = useStore(s => s.players).filter(p => p.active), cfg = useStore(s => s.settings)
  const ranked = useMemo(() => active.map(p => p.id).sort((a, b) => d.elo.rating.get(b)! - d.elo.rating.get(a)!), [active, d])
  const [step, setStep] = useState(0), [mode, setMode] = useState<Competition['mode']>('league'), [name, setName] = useState('')
  const [ids, setIds] = useState<string[]>(ranked), [rules, setRules] = useState<Rules>({ start: 501, in: 'straight', out: 'double', legsToWin: 3, setsToWin: 1 }), [rated, setRated] = useState(true)
  const [schedule, setSchedule] = useState<'single' | 'double' | 'games'>('single'), [games, setGames] = useState(6)
  const [divisions, setDiv] = useState(4), [size, setSize] = useState(18), [field, setField] = useState(0), [ladder, setLadder] = useState<Record<number, number> | null>(null), [ownRounds, setRounds] = useState(0), [tested, setTested] = useState<string>()
  const [seed] = useState(() => crypto.getRandomValues(new Uint32Array(1))[0])
  const [picked, setPicked] = useState<string[][]>([]), [league, setLeague] = useState(0)
  // Leagues keep only what still fits after their number or size was changed.
  const leagues = Array.from({ length: divisions }, (_, i) => (picked[i] ?? []).slice(0, size)), lg = Math.min(league, divisions - 1)
  const n = mode === 'league' ? leagues.flat().length : ids.length, auto = autoField(n), B = field && field <= auto ? field : auto, rounds = Math.min(ownRounds || swissRounds(n), Math.max(1, n - 1))
  const lefts = [...(n > B ? [0] : []), ...[64, 32, 16, 8, 4, 2].filter(x => x <= B)]
  const config: CompConfig = { rules, rated, ...(mode === 'gauntlet' ? { tested, schedule: schedule === 'double' ? 'double' as const : 'single' as const } : mode === 'swiss' ? { rounds } : mode === 'cup' ? { field: B, ...(ladder ? { legsByRound: Object.fromEntries(lefts.map(l => [l, ladder[l] ?? rules.legsToWin])) } : {}) } : { schedule: mode === 'roundrobin' && schedule === 'games' ? 'single' : schedule, games }), ...(mode === 'league' ? { divisions, size, playoffRules: { ...rules, legsToWin: 4, setsToWin: 1, fixedLegs: undefined, winByTwo: undefined } } : {}) }
  const title = mode === 'gauntlet' && tested ? `Gauntlet: ${d.byId.get(tested)?.name}` : MODES[mode]
  const missing = mode === 'league' ? divisions * size - n : mode === 'cup' || mode === 'swiss' ? 4 - n : 2 - n
  const made = useMemo(() => { if (step < 3 || missing > 0) return null; try { return createCompetition(name.trim() || title, mode, seeded(mode === 'league' ? ranked : ids, d), config, seed, Date.now(), mode === 'league' ? leagues : undefined) } catch (e) { return e instanceof Error ? e.message : String(e) } }, [step]) // eslint-disable-line
  const total = plannedMatches(mode, n, config), per = legMinutes(d, cfg.minutesPerLeg)
  // A cup has n − B qualifying matches; byes shorten only the first round of the main draw.
  const range = (mode === 'cup' ? lefts.map(l => [l ? l / 2 - (l === B ? Math.max(0, B - n) : 0) : n - B, l] as const) : [[total, -1] as const]).reduce(([a, b], [k, l]) => { const legs = config.legsByRound?.[l], [x, y] = legRange(legs ? { ...rules, legsToWin: legs } : rules); return [a + k * x, b + k * y] }, [0, 0])
  const pickMode = (m: Competition['mode']) => { setMode(m); if (m === 'gauntlet') setIds(tested ? [tested] : []); else if (m === 'roundrobin') setIds(ranked.slice(0, 8)); else if (m === 'swiss') setIds(ranked.slice(0, 16)); else setIds(ranked) }
  const setCount = (ds: number) => { setDiv(ds); setSize(Math.min(18, Math.max(6, Math.floor(ranked.length / ds / 2) * 2))) }
  const start = async () => { if (!made || typeof made === 'string') return; if (await run(() => commit(() => ({ comps: [made] })))) go('tournaments/' + made.id, true) }
  const toggle = (id: string) => setIds(x => x.includes(id) ? x.filter(y => y !== id) : [...x, id])
  const pickTested = (id: string) => { setTested(id); setIds([id]); scrollTo(0, 0) }
  const nextLeague = step === 1 && mode === 'league' && leagues[lg].length === size && lg < divisions - 1
  return <Page title="New tournament" up="tournaments">
    <ol className="steps">{['Format', 'Players', 'Rules', 'Preview'].map((s, i) => <li key={s} aria-current={i === step ? 'step' : undefined} className={i < step ? 'done' : ''}><button disabled={i > step} onClick={() => setStep(i)}>{s}</button></li>)}</ol>
    {step === 0 && <div className="form">
      <div className="modes">{([['league', 'League', 'Several leagues with promotion, relegation and play-offs'], ['cup', 'Cup', 'Knockout with 4 to 64 places and qualifying'], ['swiss', 'Swiss', 'Few rounds, nobody goes out, and each round pairs sets with similar points'], ['roundrobin', 'Round Robin', 'Everyone plays everyone in one table'], ['gauntlet', 'Gauntlet', 'One set, such as a new one, plays all opponents you pick. Finds its Elo fast']] as const).map(([m, l, t]) => <button key={m} aria-pressed={mode === m} onClick={() => pickMode(m)}><b>{l}</b><small>{t}</small></button>)}</div>
      <Field label="Name"><input value={name} placeholder={title} maxLength={60} onChange={e => setName(e.target.value)} /></Field>
      {mode === 'league' && <><div className="row2"><Stepper label="Leagues" value={divisions} min={2} max={8} onChange={setCount} /><Stepper label="Sets per league" value={size} min={6} max={30} step={2} onChange={setSize} /></div>
        <p className={missing > 0 ? 'warn' : 'muted'}>{ranked.length < divisions * size ? `${divisions * size - ranked.length} more players needed. Use fewer or smaller leagues.` : `${divisions * size} of your ${ranked.length} active sets play. The rest wait for the next season.`}</p></>}
      {(mode === 'league' || mode === 'roundrobin') && <Choice label="Matches" value={schedule} options={mode === 'league' ? [['single', 'One round'], ['double', 'Two rounds'], ['games', 'Short season']] : [['single', 'One round'], ['double', 'Two rounds']]} onChange={v => { setSchedule(v); if (v === 'games') setRules({ ...rules, legsToWin: 2 }) }} />}
      {mode === 'league' && schedule === 'games' && <Stepper label="Matches per set" value={games} min={1} max={2 * (size - 1)} onChange={setGames} />}
    </div>}
    {step === 1 && mode === 'league' && <LeaguePicker leagues={leagues} size={size} ranked={ranked} at={lg} onAt={setLeague} onChange={setPicked} d={d} />}
    {step === 1 && mode === 'gauntlet' && (!tested ? <><h2>Which set do you want to test?</h2><p className="muted">A set you have just bought must be in your collection first. <button className="link" onClick={() => go('player/new')}>Add a new set</button></p><PlayerPicker key="tested" selected={[]} onToggle={pickTested} /></>
      : <><div className="card tested"><Avatar p={d.byId.get(tested)} size={48} /><div><small>Set under test</small><b>{d.byId.get(tested)?.name}</b></div><button onClick={() => { setTested(undefined); setIds([]) }}>Change</button></div>
        <h2>Opponents</h2><p className="muted">{n - 1} selected. Ten to fifteen opponents of different strength give a useful Elo.</p><div className="actions">{[10, 15].filter(x => x < ranked.length).map(x => <button key={x} onClick={() => setIds([tested, ...spread(ranked.filter(y => y !== tested), x)])}>Suggest {x}</button>)}<button onClick={() => setIds([tested])}>Select none</button></div>
        <PlayerPicker key="rivals" multi byElo selected={ids} exclude={[tested]} onToggle={toggle} /></>)}
    {step === 1 && mode !== 'league' && mode !== 'gauntlet' && <><p className="muted">{n} selected</p><div className="actions"><button onClick={() => setIds(ranked)}>Select all</button><button onClick={() => setIds([])}>Select none</button>{(mode === 'cup' || mode === 'swiss') && (mode === 'cup' ? [16, 32, 64] : [8, 16, 32]).filter(x => x < ranked.length).map(x => <button key={x} onClick={() => setIds(ranked.slice(0, x))}>Top {x}</button>)}</div>
      <PlayerPicker multi selected={ids} onToggle={toggle} /></>}
    {step === 2 && <><RulesForm r={rules} onChange={r => setRules(r)} tables={mode !== 'cup'} />
      <div className="form">{mode === 'gauntlet' && <Choice label="Matches against each opponent" value={schedule === 'double' ? 'double' : 'single'} options={[['single', 'One'], ['double', 'Two']]} onChange={setSchedule} />}{mode === 'swiss' && <><Stepper label="Rounds" value={rounds} min={1} max={n - 1} onChange={setRounds} /><p className="muted">{swissRounds(n)} rounds are usual for {n} sets.{n % 2 ? ' Each round one set has a bye worth one point.' : ''}</p></>}{mode === 'cup' && <><Choice label="Main draw" value={B} options={[4, 8, 16, 32, 64].filter(x => x <= auto).map(x => [x, String(x)] as const)} onChange={setField} />
        {rules.setsToWin === 1 && <Toggle label="Longer matches each round" hint="Legs to win rise towards the final" value={!!ladder} onChange={v => setLadder(v ? { ...LADDER } : null)} />}
        {ladder && rules.setsToWin === 1 && lefts.map(l => <Stepper key={l} label={`${l ? roundName(l) : 'Qualifying'}: first to`} value={ladder[l]} min={1} max={50} onChange={v => setLadder({ ...ladder, [l]: v })} />)}</>}
        <Toggle label="Rated" hint="Matches count for Elo" value={rated} onChange={setRated} /></div></>}
    {step === 3 && (typeof made === 'string' || !made ? <p className="warn">{made ?? 'More players needed.'}</p> : <>
      <div className="tiles"><div><small>Matches</small><b>{total.toLocaleString('en-GB')}</b><small>{mode === 'league' ? 'plus play-offs' : mode === 'gauntlet' ? `${n - 1} opponents` : `${n} sets`}</small></div><div><small>Legs</small><b>{range[0] === range[1] ? range[0] : `${range[0]}–${range[1]}`}</b><small>{describe(rules).split(' · ')[0]}</small></div><div><small>Time</small><b>{duration((range[0] + range[1]) / 2 * per)}</b><small>{per.toFixed(1)} min per leg</small></div></div>
      {mode === 'league' && schedule !== 'games' && total > 200 && <p className="muted">This is a long season. A short season with {games} matches per set needs {plannedMatches('league', n, { ...config, schedule: 'games' })} matches.</p>}
      {mode === 'league' ? made.stages.map(s => <section key={s.id}><h2>{s.name}</h2><p className="names">{made.entries.filter(e => e.division === s.division).map(e => d.byId.get(e.id)?.name).join(' · ')}</p></section>)
        : mode === 'gauntlet' ? <section><h2>{d.byId.get(tested!)?.name} against</h2><p className="names">{made.entries.slice(1).map(e => d.byId.get(e.id)?.name).join(' · ')}</p></section> : <section><h2>Seeding by Elo</h2><p className="names">{made.entries.map(e => `${e.seed} ${d.byId.get(e.id)?.name}`).join(' · ')}</p></section>}
      {mode === 'swiss' && <section><h2>Round 1</h2><Pairs c={made} fixtures={made.stages[0].fixtures} d={d} /><p className="muted">Every later round is drawn when all matches of the round before are finished.</p></section>}
      {mode === 'cup' && <p className="muted">{n > B ? `${made.stages[0].fixtures.length} qualifying matches in the first step, then ${B} places in the main draw.` : B > n ? `${B - n} byes for the best seeds.` : 'Every place is filled.'}</p>}
      {made.waitlist.length > 0 && <section><h2>Waiting list</h2><p className="names">{made.waitlist.map(i => d.byId.get(i)?.name).join(' · ')}</p></section>}</>)}
    <div className="dock">{step > 0 && <button onClick={() => setStep(step - 1)}>Back</button>}{step < 3 ? <button className="primary grow" disabled={step > 0 && missing > 0 && !nextLeague || step === 0 && mode === 'league' && ranked.length < divisions * size} onClick={() => nextLeague ? (setLeague(lg + 1), scrollTo(0, 0)) : setStep(step + 1)}>{nextLeague ? `Continue to League ${lg + 2}` : step === 1 && mode === 'league' && missing > 0 ? leagues[lg].length < size ? `Pick ${size - leagues[lg].length} more` : 'Other leagues are not full yet' : step > 0 && missing > 0 ? mode === 'gauntlet' ? tested ? 'Pick at least one opponent' : 'Pick the set to test' : `${missing} more players needed` : 'Continue'}</button> : <button className="primary grow" disabled={!made || typeof made === 'string'} onClick={start}>{mode === 'gauntlet' ? 'Start gauntlet' : 'Start tournament'}</button>}</div>
  </Page>
}

/** Sets spread evenly over the whole range of Elo. */
const spread = (ranked: string[], n: number) => Array.from({ length: Math.min(n, ranked.length) }, (_, i) => ranked[Math.floor(((i + 0.5) * ranked.length) / Math.min(n, ranked.length))])

/** Fills one league after the other from a list by Elo. A set that is taken no longer shows up for the other leagues. */
function LeaguePicker({ leagues, size, ranked, at, onAt, onChange, d }: { leagues: string[][]; size: number; ranked: string[]; at: number; onAt: (i: number) => void; onChange: (l: string[][]) => void; d: Derived }) {
  const mine = leagues[at], taken = new Set(leagues.flat()), elsewhere = leagues.flatMap((l, i) => i === at ? [] : l), free = ranked.filter(x => !taken.has(x)), open = size - mine.length
  const put = (l: string[]) => onChange(leagues.map((x, i) => i === at ? l : x))
  const toggle = (id: string) => mine.includes(id) ? put(mine.filter(x => x !== id)) : open > 0 ? put([...mine, id]) : toast(`League ${at + 1} is full. Remove a set first.`)
  return <><div className="chips">{leagues.map((l, i) => <button key={i} aria-pressed={i === at} onClick={() => onAt(i)}>League {i + 1} · {l.length}/{size}</button>)}</div>
    <p className="muted">{open > 0 ? `Pick ${open} more for League ${at + 1}. ` : `League ${at + 1} is full. `}Highest Elo first. {free.length} sets are free.</p>
    <div className="actions"><button disabled={!open || !free.length} onClick={() => put([...mine, ...free.slice(0, open)])}>Fill with highest Elo</button><button disabled={!mine.length} onClick={() => put([])}>Clear</button></div>
    {mine.length > 0 && <p className="names">{mine.map(i => d.byId.get(i)?.name).join(' · ')}</p>}
    <PlayerPicker key={at} multi byElo selected={mine} exclude={elsewhere} onToggle={toggle} /></>
}

/** Pairings that are not saved yet, with the points so far and any rematch. */
function Pairs({ c, fixtures, d, rematches = [] }: { c: Competition; fixtures: Fixture[]; d: Derived; rematches?: string[][] }) {
  const stage = swissStage(c)!, first = !stage.fixtures.some(f => f.outcome?.kind === 'played'), points = new Map(swissTable(c, stage).map(r => [r.id, r.pts])), who = (id: string | null) => <>{d.byId.get(id ?? '')?.name}{!first && <small> {points.get(id ?? '')}</small>}</>
  return <ul className="plain pairs">{fixtures.map(f => <li key={f.id}>{f.b ? <><span>{who(f.a)}</span><i>v</i><span>{who(f.b)}</span>{rematches.some(r => r[0] === f.a && r[1] === f.b) && <em className="badge">Rematch</em>}</> : <><span>{who(f.a)}</span><em className="badge">Bye, 1 point</em></>}</li>)}</ul>
}
function FixtureRow({ c, f, d }: { c: Competition; f: Fixture; d: Derived }) {
  const name = (id: string | null, empty = 'To be decided') => id ? d.byId.get(id)?.name ?? '?' : empty, o = f.outcome
  const sets = (f.rules ?? c.config.rules).setsToWin > 1, score = o && (o.kind === 'played' ? (sets ? o.sets : o.legs).join('–') : o.kind === 'bye' ? 'Bye' : 'w/o')
  const ready = !o && !f.cancelled && f.a && f.b
  return <button className={'fixture' + (f.cancelled ? ' off' : '')} disabled={!f.matchId && !ready} onClick={() => f.matchId ? go('match/' + f.matchId) : playFixture(c, f)}>
    <span className={o && o.winner === 0 ? 'won' : ''}>{name(f.a, o?.kind === 'bye' ? '—' : undefined)}{ready && f.starter === 0 && <i title="Throws first">•</i>}</span><b>{score ?? (f.cancelled ? '—' : ready ? 'Play' : 'v')}</b><span className={o && o.winner === 1 ? 'won' : ''}>{ready && f.starter === 1 && <i title="Throws first">•</i>}{name(f.b, o?.kind === 'bye' ? '—' : undefined)}</span></button>
}
export function Tournament({ id }: { id: string }) {
  const c = useStore(s => s.comps.find(c => c.id === id)), child = useStore(s => s.comps.find(x => x.parentId === id)), d = useDerived()
  const cup = c?.mode === 'cup', gauntlet = c?.mode === 'gauntlet'
  const [tab, setTab] = useState<'main' | 'fixtures' | 'entries' | 'stats' | 'rules'>('main'), [div, setDiv] = useState(0), [next, setNext] = useState<ReturnType<typeof nextSeason> | null>(null), [why, setWhy] = useState(false), [own, setOwn] = useState<number | null>(null), [draw, setDraw] = useState<ReturnType<typeof drawRound> | null>(null), [manage, setManage] = useState(false)
  const matches = useStore(s => s.matches), shown = c?.stages.filter(s => s.type === 'table'), at = shown?.[Math.min(div, shown.length - 1)], gaps = useMemo(() => c && at ? pointDiffs(c, at, matches) : new Map<string, number>(), [c, at, matches])
  if (!c) return <Page title="Tournament" up="tournaments"><Empty>Tournament not found.</Empty></Page>
  const tables = c.stages.filter(s => s.type === 'table'), table = tables[Math.min(div, tables.length - 1)], D = tables.length, up = nextFixture(c), winner = champion(c), [done, count] = openCount(c)
  const change = (f: (c: Competition) => Competition) => run(() => commit(s => ({ comps: [f(s.comps.find(x => x.id === id)!)] })))
  const close = async () => { if (await confirm({ title: 'Close the regular season?', body: 'The tables are locked and the play-offs are drawn.', yes: 'Close season' })) await change(closeSeason) }
  const create = async () => {
    if (!next) return
    const all = [...next.divisions.flat(), ...next.waitlist]
    const n = createCompetition(c.name, 'league', seeded(all, d), { ...c.config, size: next.divisions[0].length }, crypto.getRandomValues(new Uint32Array(1))[0], Date.now(), next.divisions)
    n.season = (c.season ?? 1) + 1; n.parentId = c.id; n.waitlist = next.waitlist
    if (await run(() => commit(() => ({ comps: [n] })))) { setNext(null); setDiv(0); go('tournaments/' + n.id) }
  }
  const regroup = (divisions: string[][]) => next && setNext({ ...next, divisions, waitlist: ranked.filter(x => !divisions.flat().includes(x)), vacancies: divisions.reduce((n, l) => n + c.config.size! - l.length, 0) })
  const ranked = [...d.byId.values()].filter(p => p.active).map(p => p.id).sort((a, b) => d.elo.rating.get(b)! - d.elo.rating.get(a)!)
  const swiss = swissStage(c), ready = canDraw(c), round = swiss ? lastRound(swiss) : 0
  const names = (l: string[]) => l.map(i => d.byId.get(i)?.name).join(' · ') || 'None'
  return <Page title={c.name} up="tournaments" actions={<button className="icon" aria-label="Archive or delete" onClick={() => setManage(true)}><Icon n="more" /></button>}>
    <p className="muted">{c.archived && <em className="badge">Archived</em>}{MODES[c.mode]}{c.season ? ` · Season ${c.season}` : ''}{swiss ? ` · Round ${round} of ${c.config.rounds}` : ''} · {done} of {count} played</p>
    {winner && <div className="card champion"><Arch /><small>{cup ? 'Winner' : 'Champion'}</small><Avatar p={d.byId.get(winner)} size={72} /><b>{d.byId.get(winner)?.name}</b></div>}
    {up ? <div className="card"><small>{fixtureTitle(c, up)} · {describe(up.rules ?? c.config.rules)}</small><p className="versus"><b><Flag p={d.byId.get(up.a!)} />{d.byId.get(up.a!)?.name}</b><i>v</i><b><Flag p={d.byId.get(up.b!)} />{d.byId.get(up.b!)?.name}</b></p><button className="primary wide" onClick={() => playFixture(c, up)}>Play next fixture</button></div>
      : c.mode === 'league' && !c.closed ? <button className="primary wide" onClick={close}>Close regular season</button> : ready ? <button className="primary wide" onClick={() => setDraw(drawRound(c))}>Draw round {round + 1}</button> : null}
    {c.mode === 'league' && c.status === 'completed' && (child ? <button className="wide" onClick={() => go('tournaments/' + child.id)}>Open season {child.season}</button> : <button className="primary wide" onClick={() => { try { setNext(nextSeason(c, x => !!d.byId.get(x)?.active)) } catch (e) { toast(String(e)) } }}>Preview next season</button>)}
    <Tabs label="Tournament" value={tab} options={[['main', cup ? 'Bracket' : gauntlet ? 'Result' : 'Table'], ['fixtures', 'Fixtures'], ['entries', gauntlet ? 'Opponents' : 'Entries'], ['stats', 'Statistics'], ['rules', 'Rules']]} onChange={setTab} />
    {D > 1 && (tab === 'main' || tab === 'fixtures') && <div className="chips">{tables.map((s, i) => <button key={s.id} aria-pressed={i === div} onClick={() => setDiv(i)}>{s.name}</button>)}</div>}
    {tab === 'main' && gauntlet && <Gauntlet c={c} d={d} />}
    {tab === 'main' && !cup && !gauntlet && table && <><div className="scroll"><table className="standings"><thead><tr><th>#</th><th className="l">Player</th><th>Pts</th><th>P</th><th>W</th>{c.config.rules.fixedLegs && <th>D</th>}<th>L</th>{c.config.rules.setsToWin > 1 && <th>Sets</th>}<th>Legs</th><th>Leg<br />diff</th><th title="Points scored minus points scored by the opponents">Point<br />diff</th><th>Form</th></tr></thead><tbody>{standings(c, table).map((r, _, all) => { const z = c.mode === 'league' ? zone(r.pos, all.length, table.division!, D) : r.pos === 1 ? 'champion' : ''; return <tr key={r.id} className={z + (r.withdrawn ? ' off' : '')}><td>{r.pos}</td><td className="l"><button onClick={() => go('player/' + r.id)}><Flag p={d.byId.get(r.id)} />{d.byId.get(r.id)?.name}</button>{r.withdrawn && <small>Withdrawn</small>}{why && r.why && <small>By {r.why}</small>}</td><td><b>{r.pts}</b></td><td>{r.p}</td><td>{r.w}</td>{c.config.rules.fixedLegs && <td>{r.d}</td>}<td>{r.l}</td>{c.config.rules.setsToWin > 1 && <td>{r.sf}:{r.sa}</td>}<td>{r.lf}:{r.la}</td><td>{signed(r.lf - r.la)}</td><td>{signed(gaps.get(r.id) ?? 0)}</td><td className="form5">{r.form.slice(-5).map((x, i) => <i key={i} className={x}>{x}</i>)}</td></tr> })}</tbody></table></div>
      {c.mode === 'league' && <ul className="key-zones"><li className="up">Promotion</li><li className="playoffUp">Play-off</li><li className="down">Relegation</li></ul>}<button className="link" onClick={() => setWhy(!why)}>{why ? 'Hide reasons' : 'Why this rank?'}</button>
      {c.stages.filter(s => s.type === 'playoff').map(s => <section key={s.id}><h2>{s.name}</h2>{s.fixtures.map(f => <FixtureRow key={f.id} c={c} f={f} d={d} />)}</section>)}</>}
    {tab === 'main' && swiss && <SwissTable c={c} d={d} why={why} onWhy={() => setWhy(!why)} />}
    {tab === 'main' && cup && <Bracket c={c} d={d} />}
    {tab === 'fixtures' && (cup || swiss ? <Rounds list={c.stages.flatMap(s => s.fixtures)} c={c} d={d} /> : <Rounds key={table?.id} list={table?.fixtures ?? []} c={c} d={d} />)}
    {tab === 'entries' && <Entries c={c} d={d} change={change} />}
    {tab === 'stats' && <StatsPanel compId={c.id} />}
    {tab === 'rules' && <><dl className="facts">{([['Match', describe(c.config.rules)], ['Rated', c.config.rated ? 'Yes' : 'No'], ['Started', date(c.createdAt)], ...(c.mode === 'cup' ? [['Main draw', String(c.config.field)]] : gauntlet ? [['Schedule', c.config.schedule === 'double' ? 'Two matches against each opponent' : 'One match against each opponent'], ['Estimate', 'Start value, scoring above 170 compared with the opponents, wins and losses']] : swiss ? [['Rounds', String(c.config.rounds)], ['Points', '1 for a win or a bye, 0.5 for a draw'], ['Equal points', 'Buchholz, leg difference, legs won, point difference, seed']] : [['Schedule', c.config.schedule === 'double' ? 'Two rounds' : c.config.schedule === 'games' ? `${c.config.games} matches per set` : 'One round'], ['Points', '3 for a win, 1 for a draw'], ['Equal points', `${c.config.rules.setsToWin > 1 && !c.config.rules.fixedLegs ? 'Set difference, leg' : 'Leg'} difference, legs won, point difference, head-to-head, seed`]]), ...(c.config.playoffRules ? [['Play-offs', describe(c.config.playoffRules)]] : []), ...Object.entries(c.config.legsByRound ?? {}).map(([l, n]) => [Number(l) ? roundName(Number(l)) : 'Qualifying', `First to ${n} legs`])] as [string, string][]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>{swiss && <><h3>How the rounds were drawn</h3><ul className="plain">{(swiss.draws ?? []).map(x => <li key={x.round}><b>Round {x.round}:</b> {x.round === 1 ? 'upper half against lower half by seed' : `${x.rematches.length ? `${x.rematches.length} unavoidable ${x.rematches.length > 1 ? 'rematches' : 'rematch'}` : 'no rematch'}, point differences add up to ${x.gap}`}{x.bye ? `. Bye: ${d.byId.get(x.bye)?.name}` : ''}</li>)}</ul></>}{c.notes.map((n, i) => <p key={i} className="muted">{n}</p>)}
</>}
    {manage && <Manage c={c} onClose={() => setManage(false)} onDeleted={() => go('tournaments', true)} />}
    {draw && <Dialog title={`Round ${draw.draw.round}`} onClose={() => setDraw(null)} actions={<button className="primary" onClick={async () => { setDraw(null); await change(nextRound) }}>Start round {draw.draw.round}</button>}>
      <p className="muted">Points so far stand next to each name. Late entries and withdrawals are possible before you start the round.</p>{draw.draw.rematches.length > 0 && <p className="warn">A rematch cannot be avoided in this round.</p>}<Pairs c={c} fixtures={draw.fixtures} d={d} rematches={draw.draw.rematches} /></Dialog>}
    {next && <Dialog title={`Season ${(c.season ?? 1) + 1}`} onClose={() => { setNext(null); setOwn(null) }} actions={<button className="primary" disabled={next.vacancies > 0} onClick={create}>{next.vacancies ? `${next.vacancies} more players needed` : 'Create next season'}</button>}>
      <button onClick={() => setOwn(own === null ? 0 : null)}>{own === null ? 'Change the leagues' : 'Show overview'}</button>{own !== null ? <LeaguePicker leagues={next.divisions} size={c.config.size!} ranked={ranked} at={own} onAt={setOwn} onChange={regroup} d={d} /> : <>
      <h3>Promoted</h3><p>{names(next.up)}</p><h3>Relegated</h3><p>{names(next.down)}</p>{next.filled.length > 0 && <><h3>Moved up into free places</h3><p>{names(next.filled)}</p></>}{next.divisions.map((l, i) => <div key={i}><h3>League {i + 1}</h3><p className="names">{names(l)}</p></div>)}{next.waitlist.length > 0 && <><h3>Waiting list</h3><p className="names">{names(next.waitlist)}</p></>}</>}</Dialog>}
  </Page>
}
function SwissTable({ c, d, why, onWhy }: { c: Competition; d: Derived; why: boolean; onWhy: () => void }) {
  const draws = c.config.rules.fixedLegs, matches = useStore(s => s.matches), gaps = useMemo(() => pointDiffs(c, swissStage(c)!, matches), [c, matches])
  return <><div className="scroll"><table className="standings"><thead><tr><th>#</th><th className="l">Player</th><th>Pts</th><th title="Sum of the opponents' points">Buchholz</th><th>P</th><th>W</th>{draws && <th>D</th>}<th>L</th><th>Legs</th><th>Leg<br />diff</th><th title="Points scored minus points scored by the opponents">Point<br />diff</th><th>Form</th></tr></thead><tbody>{swissTable(c, swissStage(c)!).map(r => <tr key={r.id} className={(r.pos === 1 ? 'champion' : '') + (r.withdrawn ? ' off' : '')}><td>{r.pos}</td><td className="l"><button onClick={() => go('player/' + r.id)}><Flag p={d.byId.get(r.id)} />{d.byId.get(r.id)?.name}</button>{r.withdrawn && <small>Withdrawn</small>}{why && r.why && <small>By {r.why}</small>}</td><td><b>{r.pts}</b>{r.byes > 0 && <small>incl. bye</small>}</td><td>{r.buchholz}</td><td>{r.p}</td><td>{r.w}</td>{draws && <td>{r.d}</td>}<td>{r.l}</td><td>{r.lf}:{r.la}</td><td>{signed(r.lf - r.la)}</td><td>{signed(gaps.get(r.id) ?? 0)}</td><td className="form5">{r.form.slice(-5).map((x, i) => <i key={i} className={x}>{x}</i>)}</td></tr>)}</tbody></table></div>
    <p className="muted">Buchholz adds up the points of all opponents met so far. It decides between sets with equal points.</p><button className="link" onClick={onWhy}>{why ? 'Hide reasons' : 'Why this rank?'}</button></>
}
function Rounds({ list, c, d }: { list: Fixture[]; c: Competition; d: Derived }) {
  const [open, setOpen] = useState(true), groups = new Map<string, Fixture[]>()
  for (const f of list) if (!open || (!f.outcome && !f.cancelled)) { const k = fixtureTitle(c, f).replace(/^League \d+ · /, ''); groups.set(k, [...(groups.get(k) ?? []), f]) }
  return <><Choice label="Show" value={open ? 'open' : 'all'} options={[['open', 'Open'], ['all', 'All']]} onChange={v => setOpen(v === 'open')} />{!groups.size && <Empty>All matches here are played.</Empty>}{[...groups].map(([k, l]) => <section key={k}><h2>{k}</h2>{l.map(f => <FixtureRow key={f.id} c={c} f={f} d={d} />)}</section>)}<p className="muted">• throws first. Matches can be played in any order.</p></>
}
function Bracket({ c, d }: { c: Competition; d: Derived }) {
  const main = c.stages.find(s => s.type === 'bracket'), quals = c.stages.filter(s => s.type === 'qualify'), B = c.config.field!
  const rounds = main ? Array.from({ length: Math.log2(B) }, (_, i) => main.fixtures.filter(f => f.round === i + 1)) : []
  const at = rounds.findIndex(r => r.some(f => !f.outcome)), [view, setView] = useState<'tree' | number>(Math.max(0, at === -1 ? rounds.length - 1 : at))
  return <>{quals.map(s => main ? <details key={s.id}><summary>{s.name}</summary>{s.fixtures.map(f => <FixtureRow key={f.id} c={c} f={f} d={d} />)}</details> : <section key={s.id}><h2>{s.name}</h2>{s.fixtures.map(f => <FixtureRow key={f.id} c={c} f={f} d={d} />)}</section>)}
    {!main ? <p className="muted">The main draw of {B} is made after qualifying.</p> : <><div className="chips">{rounds.map((r, i) => <button key={i} aria-pressed={view === i} onClick={() => setView(i)}>{roundName(r.length * 2)}</button>)}<button aria-pressed={view === 'tree'} onClick={() => setView('tree')}>Full bracket</button></div>
      {view === 'tree' ? <div className="scroll"><div className="tree">{rounds.map((r, i) => <div key={i} className="col"><h3>{roundName(r.length * 2)}</h3><div>{r.map(f => <div key={f.id} className="node"><div>{[0, 1].map(s => { const pid = s ? f.b : f.a, o = f.outcome; return <span key={s} className={o && o.winner === s ? 'won' : ''}>{pid ? d.byId.get(pid)?.name : o?.kind === 'bye' ? 'Bye' : ' '}<b>{o?.kind === 'played' ? (f.rules ?? c.config.rules).setsToWin > 1 ? o.sets[s] : o.legs[s] : ''}</b></span> })}</div></div>)}</div></div>)}</div></div> : rounds[view].map(f => <FixtureRow key={f.id} c={c} f={f} d={d} />)}</>}</>
}
function Entries({ c, d, change }: { c: Competition; d: Derived; change: (f: (c: Competition) => Competition) => Promise<unknown> }) {
  const [adding, setAdding] = useState<string | true | null>(null), options = entryOptions(c), gauntlet = c.mode === 'gauntlet', word = gauntlet ? 'Add opponent' : 'Add late entry'
  const out = async (id: string) => {
    if (A.liveMatch(get().matches)?.compId === c.id) return toast('Finish or abandon the current match first.')
    if (await confirm({ title: `Withdraw ${d.byId.get(id)?.name}?`, body: gauntlet ? 'Its open match is dropped. A match already played stays and counts.' : c.mode === 'cup' ? 'The next opponent goes through without a match.' : c.mode === 'swiss' ? 'Its results stay. If it still has a match in this round, the opponent gets the point.' : 'Its results no longer count in this table. They still count for Elo and statistics.', yes: 'Withdraw', danger: true })) await change(x => withdraw(x, id))
  }
  const join = async (o: EntryOption) => { const p = seeded([adding as string], d)[0]; await change(x => addEntry(x, p, o)); setAdding(null); toast(`${p.name}: ${o.kind === 'waitlist' ? 'on the waiting list' : 'added'}.`) }
  return <>{options.length > 0 && <div className="actions"><button className="primary" onClick={() => setAdding(true)}>{word}</button></div>}
    <ul className="list">{c.entries.map(e => <li key={e.id}><div className={'item' + (e.state === 'active' ? '' : ' off')}><Avatar p={d.byId.get(e.id)} size={36} /><span className="grow"><b>{d.byId.get(e.id)?.name}</b><small>{gauntlet ? e.id === c.config.tested ? 'Set under test · ' : '' : `Seed ${e.seed} · `}Elo at entry {Math.round(e.elo)}{e.division !== undefined && ` · League ${e.division + 1}`}{e.state === 'withdrawn' && ' · Withdrawn'}</small></span>{c.status === 'active' && e.state === 'active' && e.id !== c.config.tested && <button className="quiet-btn" onClick={() => out(e.id)}>Withdraw</button>}</div></li>)}</ul>
    {c.waitlist.length > 0 && <section><h2>Waiting list</h2><p className="names">{c.waitlist.map(i => d.byId.get(i)?.name).join(' · ')}</p></section>}
    {adding && <Dialog title={adding === true ? word : `Add ${d.byId.get(adding)?.name}`} onClose={() => setAdding(null)}>{adding === true ? <PlayerPicker selected={[]} exclude={c.entries.map(e => e.id)} onToggle={setAdding} /> : <div className="modes">{options.map((o, i) => <button key={i} onClick={() => join(o)}><b>{o.label}</b><small>{o.detail}</small></button>)}</div>}</Dialog>}</>
}
