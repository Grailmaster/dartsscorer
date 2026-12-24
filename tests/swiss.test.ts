import { expect, test } from 'vitest'
import { addEntry, allFixtures, champion, createCompetition, dependants, entryOptions, nextRound, setResult, withdraw, type Seeded } from '../src/domain/competition'
import { canDraw, drawRound, swissRounds, swissStage, swissTable } from '../src/domain/swiss'
import { reconcile, toBase, toFiles, COMPS, type Local } from '../src/data/merge'
import type { Competition, Outcome } from '../src/domain/types'
import { rng } from '../src/domain/util'
import { R } from './x01.test'

const field = (n: number): Seeded[] => Array.from({ length: n }, (_, i) => ({ id: 'p' + String(i + 1).padStart(3, '0'), name: `Set ${i + 1}`, elo: 2000 - i }))
const played = (winner: 0 | 1 | 'draw', legs: [number, number] = winner === 'draw' ? [2, 2] : winner ? [1, 3] : [3, 1]): Outcome => ({ kind: 'played', winner, legs, sets: [0, 0] })
const make = (n: number, rounds = swissRounds(n), seed = 5) => createCompetition('S', 'swiss', field(n), { rules: R({ legsToWin: 3 }), rated: true, rounds }, seed, 0)
const open = (c: Competition) => allFixtures(c).filter(f => !f.outcome && !f.cancelled)
const finish = (c: Competition, w: () => 0 | 1 | 'draw') => { for (const f of open(c)) c = setResult(c, f.id, 'm-' + f.id, played(w())).comp; return c }
const pairs = (c: Competition) => allFixtures(c).filter(f => f.b).map(f => [f.a, f.b].sort().join())
const row = (c: Competition, id: string) => swissTable(c, swissStage(c)!).find(r => r.id === id)!

test('usual number of rounds', () => { expect([4, 5, 8, 9, 16, 17].map(swissRounds)).toEqual([2, 3, 3, 4, 4, 5]); expect(() => make(3)).toThrow(); expect(() => make(6, 6)).toThrow() })
test('B04 nine sets over four rounds', () => {
  const play = (seed: number) => { const r = rng(seed); let c = make(9, 4); for (;;) { c = finish(c, () => r() < 0.5 ? 0 : 1); if (c.status === 'completed') return c; c = nextRound(c) } }
  for (let s = 1; s <= 40; s++) {
    const c = play(s), byes = allFixtures(c).filter(f => f.outcome!.kind === 'bye')
    expect(new Set(byes.map(f => f.a)).size).toBe(4); expect(byes.length).toBe(4); expect(byes.some(f => f.matchId)).toBe(false)
    expect(pairs(c)).toHaveLength(16); expect(new Set(pairs(c)).size).toBe(16); expect(champion(c)).toBe(swissTable(c, swissStage(c)!)[0].id)
    expect(pairs(play(s))).toEqual(pairs(c))
  }
})
test('round 1 pairs the upper with the lower half, later rounds pair equal points', () => {
  let c = make(8, 3); expect(allFixtures(c).map(f => [f.a, f.b])).toEqual([['p001', 'p005'], ['p002', 'p006'], ['p003', 'p007'], ['p004', 'p008']])
  expect(canDraw(c)).toBe(false); expect(() => nextRound(c)).toThrow()
  c = nextRound(finish(c, () => 0))
  // The best seeds come first when several draws are equally good.
  const throwsOf = (id: string) => allFixtures(c).filter(f => (f.starter ? f.b : f.a) === id).length
  expect(swissStage(c)!.draws![1]).toMatchObject({ round: 2, rematches: [], gap: 0 }); for (const id of field(8).map(x => x.id)) expect(throwsOf(id)).toBeLessThanOrEqual(2)
  expect(c.stages[0].fixtures.filter(f => f.round === 2).every(f => row(c, f.a!).pts === row(c, f.b!).pts)).toBe(true)
})
test('table counts draws, byes and Buchholz', () => {
  let c = make(5, 3); expect(allFixtures(c).find(f => !f.b)!.a).toBe('p005')
  // p001 v p003, p002 v p004
  const [x, y] = open(c); c = setResult(c, x.id, 'm1', played(0)).comp; c = setResult(c, y.id, 'm2', played('draw')).comp
  expect(swissTable(c, c.stages[0]).map(r => [r.id, r.pts, r.buchholz, r.p, r.byes])).toEqual([['p001', 1, 0, 1, 0], ['p005', 1, 0, 0, 1], ['p002', 0.5, 0.5, 1, 0], ['p004', 0.5, 0.5, 1, 0], ['p003', 0, 1, 1, 0]].sort((a, b) => (b[1] as number) - (a[1] as number)))
  c = nextRound(c); expect(allFixtures(c).filter(f => !f.b).map(f => f.a)).toEqual(['p005', 'p003'])
})
test('an unavoidable rematch is marked', () => {
  let c = make(4, 3); c = nextRound(finish(c, () => 0)); c = nextRound(finish(c, () => 1)); expect(c.stages[0].draws!.flatMap(d => d.rematches)).toEqual([])
  let e = make(4, 3); e = finish(e, () => 0); e = withdraw(withdraw(e, 'p002'), 'p004'); expect(drawRound(e).draw.rematches).toEqual([['p001', 'p003']])
})
test('withdrawal gives the opponent a point and keeps earlier results', () => {
  let c = make(8, 3); c = nextRound(finish(c, () => 0)); const f = open(c)[0], before = row(c, f.b!)
  c = withdraw(c, f.a!); expect(allFixtures(c).find(x => x.id === f.id)!.outcome).toMatchObject({ kind: 'walkover', winner: 1, legs: [0, 0] })
  expect(row(c, f.b!)).toMatchObject({ pts: before.pts + 1, p: before.p }); expect(row(c, f.a!)).toMatchObject({ withdrawn: true, pos: 8, p: 1 })
  c = nextRound(finish(c, () => 0)); expect(c.stages[0].fixtures.filter(x => x.round === 3).some(x => x.a === f.a || x.b === f.a)).toBe(false)
})
test('late entries', () => {
  const late: Seeded = { id: 'x', name: 'X', elo: 1999.5 }
  let c = make(8, 3); expect(entryOptions(c).map(o => o.kind)).toEqual(['redraw'])
  const again = addEntry(c, late, entryOptions(c)[0]); expect(again.entries[1].id).toBe('x'); expect(allFixtures(again)).toHaveLength(5)
  c = setResult(c, open(c)[0].id, 'm', played(0)).comp; const was = pairs(c); c = addEntry(c, late, entryOptions(c)[0]); expect(pairs(c)).toEqual(was); expect(row(c, 'x')).toMatchObject({ pts: 0, p: 0 })
  c = nextRound(finish(c, () => 0)); expect(allFixtures(c).some(f => f.round === 2 && (f.a === 'x' || f.b === 'x'))).toBe(true)
})
test('a corrected winner removes the rounds drawn from it, corrected legs do not', () => {
  let c = make(8, 3); c = nextRound(finish(c, () => 0)); const later = open(c)[0]; c = setResult(c, later.id, 'late', played(0)).comp; const first = allFixtures(c)[0]
  expect(dependants(c, first.id)).toHaveLength(4)
  const legs = setResult(c, first.id, 'n', played(0, [3, 2])); expect(legs.archived).toEqual([]); expect(allFixtures(legs.comp)).toHaveLength(8)
  const turned = setResult(c, first.id, 'n', played(1)); expect(turned.archived).toEqual(['late']); expect(allFixtures(turned.comp)).toHaveLength(4); expect(canDraw(turned.comp)).toBe(true); expect(turned.comp.stages[0].draws).toHaveLength(1)
})
test('two devices that draw the same round agree', () => {
  const start = finish(make(8, 3), () => 0), local = (c: Competition): Local & { lastPlayers: string[] } => ({ players: [], comps: [c], matches: [], assets: [], lastPlayers: [] })
  const a = nextRound(start), b = nextRound(start), [f, g] = open(a)
  const online = setResult(a, f.id, 'ma', played(0)).comp, mine = setResult(b, g.id, 'mb', played(1)).comp
  const out = reconcile(local(mine), { [COMPS]: toFiles(local(online))[COMPS] }, { [COMPS]: toBase(COMPS, toFiles(local(start))[COMPS]) })!, c = out.comps![0]
  expect(allFixtures(c)).toHaveLength(8); expect(allFixtures(c).filter(x => x.round === 2 && x.outcome).map(x => x.matchId).sort()).toEqual(['ma', 'mb'])
})
test('large fields are drawn quickly and without rematches', () => {
  const r = rng(3); let c = make(72)
  for (;;) { c = finish(c, () => r() < 0.45 ? 0 : 1); if (c.status === 'completed') break; const t = performance.now(); c = nextRound(c); expect(performance.now() - t).toBeLessThan(3000) }
  expect(allFixtures(c)).toHaveLength(252); expect(new Set(pairs(c)).size).toBe(252)
})
