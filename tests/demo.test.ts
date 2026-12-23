/** Plays a complete invented season dart by dart. With DEMO=1 it also writes docs/demo-backup.xlsx. */
import { expect, it } from 'vitest'
import { mkdirSync, writeFileSync } from 'node:fs'
import { allFixtures, closeSeason, createCompetition, nextSeason, setResult, type Seeded } from '../src/domain/competition'
import { advise } from '../src/domain/checkout'
import { replay, type Dart, type Rules } from '../src/domain/match'
import { points, type Field } from '../src/domain/x01'
import { rng } from '../src/domain/util'
import { eloTable } from '../src/domain/rating'
import { fromSheets, toSheets } from '../src/data/archive'
import { readXlsx, writeXlsx } from '../src/data/xlsx'
import { DEFAULTS, type Dataset } from '../src/data/store'
import type { Competition, MatchDoc, Player } from '../src/domain/types'
import { ORDER } from '../src/ui/board'

const A = ['Falcon', 'Nova', 'Orion', 'Comet', 'Raven', 'Titan', 'Vortex', 'Ember', 'Atlas'], B = ['Mk1', 'Mk2', 'Pro', 'Edge', 'Slim', 'Grip', 'Zero', 'Max'], M = ['Northfield', 'Oakline', 'Silverpoint', 'Tern', 'Quarry']
it('plays a full season, play-offs, a new season and a cup', () => {
  const r = rng(2026), start = Date.UTC(2026, 8, 1, 17), players: Player[] = A.flatMap((a, i) => B.map((b, j): Player => ({ id: `demo-${i}-${j}`, name: `${a} ${b}`, active: true, startElo: 2800 - (1000 * (i * 8 + j)) / 71, eloSource: 'estimated', brand: M[(i + j) % 5], model: a, weightG: 20 + ((i * 3 + j) % 6), shaft: ['Short', 'Medium', 'Long'][j % 3], flight: ['Standard', 'Slim'][i % 2], setups: [{ version: 1, validFrom: '2026-09-01' }], createdAt: start })))
  const skill = new Map(players.map((p, i) => [p.id, 0.36 - i * 0.0016 + (r() - 0.5) * 0.06])), matches: MatchDoc[] = []
  let clock = start, seq = 0
  const hit = (aim: Field, s: number): Field => {
    const x = r(), n = Number(aim.slice(1)), i = ORDER.indexOf(n), near = 'S' + ORDER[(i + (r() < 0.5 ? 1 : 19)) % 20]
    if (aim === 'DB') return x < s * 0.6 ? 'DB' : x < s * 1.6 ? 'SB' : 'S' + (1 + Math.floor(r() * 20))
    if (aim[0] === 'S') return x < 0.86 ? aim : near
    if (aim[0] === 'T') return x < s * 0.55 ? aim : x < 0.68 ? 'S' + n : near
    return x < s * 0.75 ? aim : x < 0.55 ? 'M' : x < 0.85 ? 'S' + n : near
  }
  const play = (c: Competition, id: string): Competition => {
    const f = allFixtures(c).find(f => f.id === id)!, rules: Rules = f.rules ?? c.config.rules, ids = [f.a!, f.b!]
    let darts: Dart[] = [], st = replay(rules, f.starter, darts)
    while (!st.over) {
      const rest = st.rest[st.toThrow], ad = advise(rest, st.dartsLeft, rules.out), aim = ad?.route[0] ?? 'T20'
      clock += st.dartsLeft === 3 ? 16000 : 2500
      const d: Dart = { f: hit(aim, skill.get(ids[st.toThrow])!), t: clock, o: 60 }
      if (r() < 0.9) d.a = aim
      expect(points(d.f)).toBeGreaterThanOrEqual(0)
      darts = [...darts, d]; st = replay(rules, f.starter, darts)
    }
    clock += 90000; if (new Date(clock).getUTCHours() >= 20) clock += 21 * 3600000 - (clock % 1000)
    const m: MatchDoc = { id: `demo-m${++seq}`, rules, sides: [0, 1].map(i => ({ playerId: ids[i], name: players.find(p => p.id === ids[i])!.name, setup: 1 })) as MatchDoc['sides'], starter: f.starter, status: 'final', rated: true, darts, redo: [], ack: 0, mult: 'S', createdAt: darts[0].t, finishedAt: clock, finalSeq: seq, revision: 1, compId: c.id, fixtureId: id }
    matches.push(m)
    return setResult(c, id, m.id, { kind: 'played', winner: st.winner!, legs: st.legsWon, sets: st.setsWon }).comp
  }
  const playAll = (c: Competition, max = Infinity) => { for (let i = 0; i < max; i++) { const f = allFixtures(c).filter(f => !f.outcome && f.a && f.b).sort((a, b) => a.round - b.round)[0]; if (!f) break; c = play(c, f.id) } return c }
  const seeds = (): Seeded[] => { const e = eloTable(players, matches).rating; return players.map(p => ({ id: p.id, name: p.name, elo: e.get(p.id)! })) }
  const rules: Rules = { start: 501, in: 'straight', out: 'double', legsToWin: 2, setsToWin: 1 }, cfg = { rules, rated: true, schedule: 'games' as const, games: 6, divisions: 4, size: 18, playoffRules: { ...rules, legsToWin: 4 } }
  let one = playAll(createCompetition('Home League', 'league', seeds(), cfg, 11, start)); one = playAll(closeSeason(one)); expect(one.status).toBe('completed'); expect(matches.length).toBe(219)
  let cup = playAll(createCompetition('Autumn Cup', 'cup', seeds().slice(0, 20), { rules, rated: true, field: 16, legsByRound: { 0: 2, 16: 2, 8: 3, 4: 3, 2: 4 } }, 5, clock)); expect(cup.status).toBe('completed')
  const nx = nextSeason(one, () => true); expect(nx.divisions.map(d => d.length)).toEqual([18, 18, 18, 18])
  let two = createCompetition('Home League', 'league', seeds(), cfg, 12, clock, nx.divisions); two.season = 2; two.parentId = one.id; two = playAll(two, 25)
  const data: Dataset = { players, matches, comps: [one, cup, two], assets: [], settings: DEFAULTS, meta: { datasetId: 'demo', revision: 1, ancestors: [], eloScale: 2 } }
  const bytes = writeXlsx(toSheets(data, 'demo-1', 'demo')), back = fromSheets(readXlsx(bytes)); expect(back.data.matches).toEqual(matches)
  if (process.env.DEMO) { mkdirSync('docs', { recursive: true }); writeFileSync('docs/demo-backup.xlsx', bytes); console.log(matches.reduce((n, m) => n + m.darts.length, 0), 'darts') }
}, 60000)
