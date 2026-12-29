import { expect, test } from 'vitest'
import { addEntry, allFixtures, createCompetition, entryOptions, plannedMatches, setResult, withdraw } from '../src/domain/competition'
import { estimateElo, gauntletEstimate, gauntletResults, startFor } from '../src/domain/gauntlet'
import { eloTable } from '../src/domain/rating'
import type { Dart } from '../src/domain/match'
import type { Competition, MatchDoc, Player } from '../src/domain/types'
import { R } from './x01.test'

const ids = ['new', 'a', 'b', 'c', 'd'], rules = R({ legsToWin: 1 })
const make = (schedule: 'single' | 'double' = 'single', seed = 3) => createCompetition('G', 'gauntlet', ids.map((id, i) => ({ id, name: id, elo: 2300 + 100 * i })), { rules, rated: true, schedule, tested: 'new' }, seed, 1)
const outcome = (winner: 0 | 1) => ({ kind: 'played' as const, winner, legs: winner ? [0, 1] as [number, number] : [1, 0] as [number, number], sets: [0, 0] as [number, number] })

test('one set meets every opponent, who never meet each other', () => {
  const c = make(), f = allFixtures(c)
  expect(f.map(x => x.a)).toEqual(['new', 'new', 'new', 'new']); expect(f.map(x => x.b).sort()).toEqual(['a', 'b', 'c', 'd']); expect(f.map(x => x.starter)).toEqual([0, 1, 0, 1])
  const two = allFixtures(make('double')); expect(two).toHaveLength(plannedMatches('gauntlet', 5, { ...c.config, schedule: 'double' }))
  for (const id of ids.slice(1)) expect(two.filter(x => x.b === id).map(x => x.starter).sort()).toEqual([0, 1])
  expect(() => createCompetition('G', 'gauntlet', [{ id: 'new', name: '', elo: 1 }], c.config, 1, 1)).toThrow('opponent')
  expect(() => createCompetition('G', 'gauntlet', [{ id: 'a', name: '', elo: 1 }, { id: 'b', name: '', elo: 1 }], c.config, 1, 1)).toThrow('test')
})
test('ends after the last match, takes more opponents later and drops only open matches', () => {
  let c = make(); const f = allFixtures(c)
  c = setResult(c, f[0].id, 'm0', outcome(0)).comp; c = withdraw(c, f[0].b!); expect(gauntletResults(c)).toHaveLength(4); expect(gauntletResults(c)[0].score).toBe(1)
  c = withdraw(c, f[1].b!); expect(gauntletResults(c)).toHaveLength(3)
  for (const x of f.slice(2)) c = setResult(c, x.id, x.id, outcome(1)).comp
  expect(c.status).toBe('completed')
  const more = addEntry(c, { id: 'e', name: 'e', elo: 2000 }, entryOptions(c)[0]); expect(more.status).toBe('active'); expect(allFixtures(more)).toHaveLength(5); expect(allFixtures(more).at(-1)).toMatchObject({ a: 'new', b: 'e', round: 5 })
})
test('estimate follows results and scoring, and gets surer', () => {
  const win = { rival: 2300, score: 1 }, loss = { rival: 2300, score: 0 }, many = Array.from({ length: 10 }, () => win)
  expect(estimateElo(2300, [win, loss]).value).toBeCloseTo(2300, 3)
  const w = estimateElo(2300, many); expect(w.value).toBeGreaterThan(2500); expect(w.margin).toBeLessThan(estimateElo(2300, [win]).margin)
  const s = (own: number) => ({ own: { points: own * 200, visits: 200 }, rivals: { points: 50 * 200, visits: 200 }, elo: 2300 })
  expect(estimateElo(2300, [], s(50)).value).toBeCloseTo(2300, 3); expect(estimateElo(2300, [], s(53)).value).toBeGreaterThan(2430); expect(estimateElo(2300, [], s(47)).value).toBeLessThan(2170)
})
test('taking over the estimate ends the replayed Elo at that value', () => {
  const players = ids.map((id, i) => ({ id, name: id, active: true, startElo: 2300 + 100 * i, eloSource: 'entered', setups: [], createdAt: 0 })) as unknown as Player[]
  let c: Competition = make(); const ms: MatchDoc[] = []
  for (const f of allFixtures(c)) {
    const lead = ['T20', 'T20', 'T20', 'T20', 'T20', 'T20', 'T20', 'T19', 'D12'], darts: Dart[] = [], first = f.starter === 0 ? lead : ['M', 'M', 'M', 'M', 'M', 'M', 'M', 'M', 'M'], second = f.starter === 0 ? ['M', 'M', 'M', 'M', 'M', 'M'] : lead
    for (let i = 0; i < 9; i += 3) for (const l of [first, second]) for (const x of l.slice(i, i + 3)) darts.push({ f: x, t: darts.length, o: 0 } as Dart)
    const id = 'm' + f.round; ms.push({ id, compId: c.id, rules, sides: [{ playerId: 'new', name: '', setup: 1 }, { playerId: f.b!, name: '', setup: 1 }], starter: f.starter, status: 'final', rated: true, darts, finalSeq: f.round, finishedAt: f.round } as unknown as MatchDoc)
    c = setResult(c, f.id, id, outcome(0)).comp
  }
  const now = eloTable(players, ms).rating, est = gauntletEstimate(c, ms, now); expect(est.value).toBeGreaterThan(now.get('new')!)
  const start = startFor(players, ms, 'new', est.value); expect(eloTable(players.map(p => p.id === 'new' ? { ...p, startElo: start } : p), ms).rating.get('new')).toBeCloseTo(est.value, 2)
})
