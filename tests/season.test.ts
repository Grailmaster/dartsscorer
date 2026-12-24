import { describe as D, expect, it } from 'vitest'
import { addEntry, allFixtures, bracketOrder, closeSeason, champion, createCompetition, dependants, entryOptions, findFixture, nextSeason, setResult, stageOf, withdraw, type Seeded } from '../src/domain/competition'
import { circle, standings } from '../src/domain/league'
import { eloFromRanks, eloStep, eloTable, expected, widerElo } from '../src/domain/rating'
import { avg3, collect, doublesHit, legRecords, matchStats, merge, empty } from '../src/domain/stats'
import type { Dart, Rules } from '../src/domain/match'
import type { Competition, MatchDoc, Outcome, Player } from '../src/domain/types'
import { rng } from '../src/domain/util'
import { R, seq } from './x01.test'

const field = (n: number): Seeded[] => Array.from({ length: n }, (_, i) => ({ id: 'p' + String(i + 1).padStart(3, '0'), name: `Set ${i + 1}`, elo: 2000 - i }))
const win = (w: 0 | 1): Outcome => ({ kind: 'played', winner: w, legs: w ? [1, 3] : [3, 1], sets: [0, 0] })
const league = (o = {}) => ({ rules: R({ legsToWin: 3 }), rated: true, schedule: 'single' as const, divisions: 4, size: 18, playoffRules: R({ legsToWin: 4 }), ...o })
/** Fast variant of setResult for long simulations. */
function playAll(c: Competition, seed = 1): Competition {
  const r = rng(seed); let guard = 0
  for (;;) {
    const f = allFixtures(c).find(f => !f.outcome && !f.cancelled && f.a && f.b)
    if (!f || guard++ > 2000) return c
    if (stageOf(c, f.id)!.type === 'table') { c = structuredClone(c); for (const x of allFixtures(c)) if (!x.outcome && !x.cancelled) { x.outcome = win(r() < 0.5 ? 0 : 1); x.matchId = 'm' + x.id } ; continue }
    c = setResult(c, f.id, 'm' + f.id, win(r() < 0.5 ? 0 : 1)).comp
  }
}
const spread = (c: Competition) => { const d = new Map<string, number>(); for (const f of allFixtures(c)) { const [s, o] = f.starter ? [f.b!, f.a!] : [f.a!, f.b!]; d.set(s, (d.get(s) ?? 0) + 1); d.set(o, (d.get(o) ?? 0) - 1) } return Math.max(...[...d.values()].map(Math.abs)) }

D('league', () => {
  it('B01 full season with play-offs and next season', () => {
    let c = createCompetition('L', 'league', field(81), league(), 5, 0)
    expect(c.stages.map(s => s.fixtures.length)).toEqual([153, 153, 153, 153])
    expect(c.waitlist.length).toBe(9); expect(spread(c)).toBeLessThanOrEqual(1)
    const n = new Map<string, number>(); for (const f of allFixtures(c)) for (const p of [f.a!, f.b!]) n.set(p, (n.get(p) ?? 0) + 1)
    expect(new Set(n.values())).toEqual(new Set([17]))
    expect(() => closeSeason(c)).toThrow()
    c = closeSeason(playAll(c)); expect(c.stages.filter(s => s.type === 'playoff').length).toBe(3); expect(c.status).toBe('active')
    c = playAll(c, 2); expect(c.status).toBe('completed'); expect(champion(c)).toBeTruthy()
    const nx = nextSeason(c, () => true)
    expect(nx.divisions.map(d => d.length)).toEqual([18, 18, 18, 18]); expect(nx.vacancies).toBe(0)
    expect(new Set(nx.divisions.flat()).size).toBe(72)
    nx.divisions.forEach((d, i) => d.forEach(id => expect(Math.abs(c.entries.find(e => e.id === id)!.division! - i)).toBeLessThanOrEqual(1)))
  })
  it('B02 games per player', () => {
    for (const [k, total] of [[6, 54], [34, 306], [20, 180], [7, 63]]) {
      const c = createCompetition('L', 'league', field(18), league({ divisions: 1, schedule: 'games', games: k }), 9, 0)
      expect(c.stages[0].fixtures.length).toBe(total); expect(spread(c)).toBeLessThanOrEqual(1)
      const pairs = new Map<string, string[]>()
      for (const f of allFixtures(c)) { const key = [f.a, f.b].sort().join(); pairs.set(key, [...(pairs.get(key) ?? []), f.starter ? f.b! : f.a!]) }
      for (const s of pairs.values()) { expect(s.length).toBeLessThan(3); if (s.length === 2) expect(s[0]).not.toBe(s[1]) }
    }
  })
  it('blocks a short field', () => { expect(() => createCompetition('L', 'league', field(60), league(), 1, 0)).toThrow('12 more players needed.') })
  it('B07 a sold set is neutralised, relegated and replaced', () => {
    let c = createCompetition('L', 'league', field(26), league({ divisions: 4, size: 6 }), 3, 0)
    const gone = c.entries[0].id, mine = allFixtures(c).filter(f => f.a === gone || f.b === gone)
    for (const f of mine.slice(0, 2)) c = setResult(c, f.id, 'm' + f.id, win(0)).comp
    c = withdraw(c, gone)
    const t = standings(c, c.stages[0]); expect(t.at(-1)!.id).toBe(gone); expect(t.every(r => r.p === 0)).toBe(true)
    expect(allFixtures(c).filter(f => f.cancelled).length).toBe(3)
    c = playAll(closeSeason(playAll(c)))
    const nx = nextSeason(c, id => id !== gone)
    expect(nx.divisions.map(d => d.length)).toEqual([6, 6, 6, 6]); expect(nx.divisions.flat()).not.toContain(gone); expect(nx.waitlist.length).toBe(1)
  })
  it('expansion to 19 returns to 18', () => {
    let c = createCompetition('L', 'league', field(24), league({ size: 6 }), 3, 0)
    c = addEntry(c, { id: 'new', name: 'New', elo: 1500 }, entryOptions(c).find(o => o.kind === 'expand')!)
    expect(c.stages[3].fixtures.length).toBe(21)
    c = playAll(closeSeason(playAll(c))); const nx = nextSeason(c, () => true)
    expect(nx.divisions.map(d => d.length)).toEqual([6, 6, 6, 6]); expect(nx.waitlist.length).toBe(1)
  })
  it('tie-breaks: head to head, then seed', () => {
    let c = createCompetition('R', 'roundrobin', field(3), league(), 1, 0)
    const beat = (a: string, b: string, legs: [number, number]) => { const f = allFixtures(c).find(f => [f.a, f.b].includes(a) && [f.a, f.b].includes(b))!; const s = f.a === a ? 0 : 1; c = setResult(c, f.id, 'm', { kind: 'played', winner: s, legs: s ? [legs[1], legs[0]] : legs, sets: [0, 0] }).comp }
    beat('p003', 'p001', [3, 1]); beat('p001', 'p002', [3, 1]); beat('p002', 'p003', [3, 1])
    expect(standings(c, c.stages[0]).map(r => r.id)).toEqual(['p001', 'p002', 'p003']); expect(c.status).toBe('completed')
  })
})
D('round robin', () => {
  it('B08 expansion keeps old fixtures', () => {
    let c = createCompetition('R', 'roundrobin', field(6), league(), 1, 0); const old = c.stages[0].fixtures.map(f => f.id)
    c = setResult(c, old[0], 'm', win(0)).comp
    c = addEntry(c, { id: 'x', name: 'x', elo: 1500 }, entryOptions(c)[0])
    expect(c.stages[0].fixtures.length).toBe(21); expect(c.stages[0].fixtures.slice(0, 15).map(f => f.id)).toEqual(old); expect(c.stages[0].fixtures[0].outcome).toBeTruthy()
  })
  it('odd field has byes', () => { expect(circle(['a', 'b', 'c', 'd', 'e']).map(r => r.length)).toEqual([2, 2, 2, 2, 2]) })
})
D('cup', () => {
  it('bracket order', () => { expect(bracketOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]) })
  it('B03 qualification counts and longer rounds', () => {
    for (const [n, q] of [[72, [8]], [130, [65, 1]], [64, []], [81, [17]]] as [number, number[]][]) {
      let c = createCompetition('C', 'cup', field(n), league({ field: 64, legsByRound: { 0: 3, 64: 4, 2: 11 } }), 4, 0)
      if (n === 72) { const f = c.stages[0].fixtures; expect([f[0].a, f[0].b, f[7].a, f[7].b]).toEqual(['p057', 'p072', 'p064', 'p065']) }
      c = playAll(c)
      expect(c.stages.filter(s => s.type === 'qualify').map(s => s.fixtures.length)).toEqual(q)
      expect(allFixtures(c).length).toBe(n - 1); expect(c.status).toBe('completed'); expect(champion(c)).toBeTruthy()
      expect(c.stages.at(-1)!.fixtures.at(-1)!.rules!.legsToWin).toBe(11)
    }
  })
  it('byes go to the best seeds', () => {
    const c = createCompetition('C', 'cup', field(6), league(), 4, 0), b = allFixtures(c).filter(f => f.outcome?.kind === 'bye')
    expect(b.map(f => f.a ?? f.b)).toEqual(['p001', 'p002'])
    const later = addEntry(setResult(c, allFixtures(c)[1].id, 'm', win(0)).comp, { id: 'z', name: 'z', elo: 1 }, { kind: 'bye', label: '', detail: '', fixtureId: b[0].id })
    expect([later.stages[0].fixtures[0].a, later.stages[0].fixtures[0].b, later.stages[0].fixtures[0].outcome]).toEqual(['p001', 'z', undefined])
  })
  it('B14 a corrected semi-final archives the final', () => {
    const c = playAll(createCompetition('C', 'cup', field(4), league(), 4, 0)), semi = c.stages[0].fixtures[0]
    expect(dependants(c, semi.id).length).toBe(1)
    const same = setResult(c, semi.id, semi.matchId, { ...semi.outcome!, legs: [3, 2] }); expect(same.archived).toEqual([])
    const flip = setResult(c, semi.id, semi.matchId, win(semi.outcome!.winner === 0 ? 1 : 0))
    expect(flip.archived.length).toBe(1); expect(flip.comp.status).toBe('active'); expect(findFixture(flip.comp, c.stages[0].fixtures[2].id)!.a).toBe(semi.outcome!.winner === 0 ? semi.b : semi.a)
  })
  it('withdrawal gives a walkover', () => {
    let c = createCompetition('C', 'cup', field(4), league(), 4, 0); c = withdraw(c, 'p001')
    expect(c.stages[0].fixtures[0].outcome).toMatchObject({ kind: 'walkover', winner: 1 })
  })
})
const player = (id: string): Player => ({ id, name: id, active: true, startElo: 2300, eloSource: 'estimated', setups: [], createdAt: 0 })
let n = 0
const match = (darts: string, o: Partial<MatchDoc> = {}): MatchDoc => ({ id: 'm' + ++n, rules: R(), sides: [{ playerId: 'A', name: 'A', setup: 1 }, { playerId: 'B', name: 'B', setup: 1 }], starter: 0, status: 'final', rated: true, darts: seq(darts), redo: [], ack: 0, mult: 'S', createdAt: 0, finishedAt: n, finalSeq: n, revision: 1, ...o })
D('ratings and statistics', () => {
  it('B09 Elo and its revision', () => {
    expect(eloStep(2300, 2300, 1)).toEqual([2340, 2260])
    const r = R({ start: 40, out: 'double' }), a = match('D20', { rules: { ...r, start: 501 } })
    expect(eloTable([player('A'), player('B')], [a]).rating.get('A')).toBe(2300) // unfinished: no rating
    const m = (d: string) => match(d), leg = 'T20 T20 T20 M M M T20 T20 T20 M M M T20 T19 D12', lose = 'M M M ' + 'T20 T20 T20 M M M T20 T20 T20 M M M T20 T19 D12'
    expect([...eloTable([player('A'), player('B')], [m(leg)]).rating.values()]).toEqual([2340, 2260])
    expect([...eloTable([player('A'), player('B')], [m(lose)]).rating.values()]).toEqual([2260, 2340])
  })
  it('the wider scale keeps every win chance and carries old ratings over exactly', () => {
    const old = (a: number, b: number) => 1 / (1 + 10 ** ((b - a) / 400)); let a = 1650, b = 1350, x = widerElo(a), y = widerElo(b)
    expect([x, y]).toEqual([2800, 1800])
    for (const s of [0, 1, 0, 0, 1] as const) { expect(expected(x, y)).toBeCloseTo(old(a, b), 12); const d = 24 * (s - old(a, b)); a += d; b -= d; [x, y] = eloStep(x, y, s); expect(x).toBeCloseTo(widerElo(a), 9); expect(y).toBeCloseTo(widerElo(b), 9) }
  })
  it('start ratings from ranks', () => { expect(eloFromRanks([50, 60, 55, 70, 40])).toEqual([2050, 2550, 2300, 2800, 1800]); expect(eloFromRanks([1])).toEqual([2300]) })
  it('A10 and A11 weighted rates', () => {
    const a = { ...empty(), points: 501, avgDarts: 15, hits: 1, tries: 4 }, b = { ...empty(), points: 300, avgDarts: 12 }
    expect(avg3(merge(a, b))).toBeCloseTo(89, 6); expect(doublesHit(a)).toBe(0.25)
  })
  it('B11 records', () => {
    const nine = 'T20 T20 T20 M M M T20 T20 T20 M M M T20 T19 D12'
    const eleven = 'T20 T20 T20 M M M T20 T20 T20 M M M T20 S1 S20 M M M S20 D20'
    const rec = legRecords([match(eleven), match(nine), match(nine)])
    expect(rec.map(r => [r.rank, r.darts])).toEqual([[1, 9], [1, 9], [3, 11]]); expect(rec[0].checkout).toBe(141)
    const s = collect([match(nine)]).get('A')!; expect([s.over[6], s.highOut, s.fewest, avg3(s)]).toEqual([2, 141, 9, 167]); expect(s.f9).toBe(501)
  })
})

it('doubles hit counts misses without a recorded target', () => {
  const rules: Rules = { start: 40, in: 'straight', out: 'double', legsToWin: 1, setsToWin: 1 }
  const darts = ['M', 'S20', 'S5', 'M', 'M', 'M', 'S5', 'M', 'M', 'M', 'M', 'M', 'D5'].map((f, t) => ({ f, t, o: 0 }) as Dart)
  const m = { id: 'm', rules, sides: [{ playerId: 'a', name: 'a', setup: 1 }, { playerId: 'b', name: 'b', setup: 1 }], starter: 0, status: 'final', darts } as unknown as MatchDoc
  // a: 40 M, S20, 20 S5 (three tries), 15 S5, 10 M, M (two), 10 D5. b: six misses at double 20.
  const [a, b] = matchStats(m)
  expect([a.hits, a.tries, a.doubles, a.guessedVisits]).toEqual([1, 6, { D20: [0, 2], D10: [0, 1], D5: [1, 3] }, 2]); expect([b.hits, b.tries]).toEqual([0, 6]); expect(doublesHit(b)).toBe(0)
})
