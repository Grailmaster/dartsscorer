import { expect, test } from 'vitest'
import { fillPoints, pointDiffs, scored } from '../src/domain/pointdiff'
import { allFixtures, createCompetition, setResult, withdraw } from '../src/domain/competition'
import { standings } from '../src/domain/league'
import { matchStats } from '../src/domain/stats'
import type { MatchDoc } from '../src/domain/types'
import { R } from './x01.test'

// 101 up: the first side scores 101 in one leg, the second 60 and then a bust.
const rules = { ...R(), start: 101 }, darts = ['T20', 'S1', 'M', 'T20', 'M', 'M', 'M', 'M', 'M', 'T20', 'D20', 'D20'].map((f, i) => ({ f, t: i, o: 0 }))
const match = (id: string, a: string, b: string, o: object = {}) => ({ id, rules, sides: [{ playerId: a, name: a, setup: 1 }, { playerId: b, name: b, setup: 1 }], starter: 0, status: 'final', darts: [...darts.slice(0, 9), { f: 'T20', t: 9, o: 0 }], ...o }) as unknown as MatchDoc

test('counts points scored, without busts', () => {
  // 61 and then 0 for the first side, 60 and then a bust for the second.
  expect(scored(match('m', 'a', 'b'))).toEqual([61, 60])
  expect(scored(match('m', 'a', 'b', { darts: ['T20', 'S1', 'D20'].map((f, i) => ({ f, t: i, o: 0 })) }))).toEqual([101, 0])
})
test('adds up to zero, follows the fixture and leaves out withdrawn sets', () => {
  let c = createCompetition('L', 'roundrobin', ['a', 'b', 'c'].map((id, i) => ({ id, name: id, elo: 2300 - i })), { rules, rated: true, schedule: 'single' }, 1, 1)
  const won = ['T20', 'S1', 'D20'].map((f, i) => ({ f, t: i, o: 0 })), ms: MatchDoc[] = []
  for (const f of allFixtures(c)) { const id = 'm' + ms.length, turned = ms.length === 1; ms.push(match(id, turned ? f.b! : f.a!, turned ? f.a! : f.b!, { compId: c.id, darts: won })); c = setResult(c, f.id, id, { kind: 'played', winner: turned ? 1 : 0, legs: turned ? [0, 1] : [1, 0], sets: [0, 0] }).comp }
  const d = pointDiffs(c, c.stages[0], ms); expect([...d.values()].reduce((a, b) => a + b, 0)).toBe(0)
  for (const e of c.entries) expect(d.get(e.id)).toBe(allFixtures(c).reduce((n, f) => n + (f.a !== e.id && f.b !== e.id ? 0 : (f.outcome!.winner === 0 ? f.a : f.b) === e.id ? 101 : -101), 0))
  const w = withdraw(c, 'c'); expect(pointDiffs(w, w.stages[0], ms).get('c')).toBe(0)
})
test('point difference ranks after legs won and before head-to-head', () => {
  let c = createCompetition('L', 'roundrobin', ['a', 'b', 'c', 'd'].map((id, i) => ({ id, name: id, elo: 2300 - i })), { rules, rated: true, schedule: 'single' }, 1, 1)
  // a, b and c beat each other in a circle and all beat d. Only the points differ.
  const beats: Record<string, number> = { ab: 10, bc: 50, ca: 30, ad: 5, bd: 5, cd: 5 }
  const fill = (points: boolean) => { let x = c; for (const f of allFixtures(c)) { const ab = beats[f.a! + f.b!], n = ab ?? beats[f.b! + f.a!], w = ab ? 0 : 1; x = setResult(x, f.id, 'm' + f.id, { kind: 'played', winner: w, legs: w ? [0, 1] : [1, 0], sets: [0, 0], ...(points ? { points: (w ? [100 - n, 100] : [100, 100 - n]) as [number, number] } : {}) }).comp } return x }
  const t = standings(fill(true), fill(true).stages[0]); expect(t.map(r => [r.id, r.diff])).toEqual([['b', 45], ['c', -15], ['a', -15], ['d', -15]])
  expect(t[1].why).toBe('point difference'); expect(t[2].why).toBe('head-to-head points')
  // Without points on every result the earlier order stays.
  expect(standings(fill(false), fill(false).stages[0]).map(r => r.id)).toEqual(['a', 'b', 'c', 'd'])
})
test('older results get their points while a tournament runs, not after it has ended', () => {
  const c = createCompetition('L', 'roundrobin', ['a', 'b', 'c'].map((id, i) => ({ id, name: id, elo: 2300 - i })), { rules, rated: true, schedule: 'single' }, 1, 1), f = allFixtures(c)[0], ms = [match('m', f.a!, f.b!, { compId: c.id })]
  const played = setResult(c, f.id, 'm', { kind: 'played', winner: 0, legs: [1, 0], sets: [0, 0] }).comp, [x] = fillPoints([played], ms)
  expect(allFixtures(x)[0].outcome!.points).toEqual([61, 60]); expect(fillPoints([x], ms)[0]).toBe(x)
  const done: typeof played = { ...played, status: 'completed' }; expect(fillPoints([done], ms)[0]).toBe(done)
})
test('match statistics give the same points as the tables', () => {
  for (const m of [match('m', 'a', 'b'), match('m', 'a', 'b', { darts })]) expect(matchStats(m).map(a => a.points)).toEqual(scored(m))
})
