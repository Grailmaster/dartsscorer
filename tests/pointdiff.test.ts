import { expect, test } from 'vitest'
import { pointDiffs, scoreGap } from '../src/domain/pointdiff'
import { allFixtures, createCompetition, setResult, withdraw } from '../src/domain/competition'
import type { MatchDoc } from '../src/domain/types'
import { R } from './x01.test'

// 101 up: the first side scores 101 in one leg, the second 60 and then a bust.
const rules = { ...R(), start: 101 }, darts = ['T20', 'S1', 'M', 'T20', 'M', 'M', 'M', 'M', 'M', 'T20', 'D20', 'D20'].map((f, i) => ({ f, t: i, o: 0 }))
const match = (id: string, a: string, b: string, o: object = {}) => ({ id, rules, sides: [{ playerId: a, name: a, setup: 1 }, { playerId: b, name: b, setup: 1 }], starter: 0, status: 'final', darts: [...darts.slice(0, 9), { f: 'T20', t: 9, o: 0 }], ...o }) as unknown as MatchDoc

test('counts points scored, without busts', () => {
  // 61 and then 0 for the first side, 60 and then a bust for the second.
  expect(scoreGap(match('m', 'a', 'b'))).toBe(1)
  expect(scoreGap(match('m', 'a', 'b', { darts: ['T20', 'S1', 'D20'].map((f, i) => ({ f, t: i, o: 0 })) }))).toBe(101)
})
test('adds up to zero, follows the fixture and leaves out withdrawn sets', () => {
  let c = createCompetition('L', 'roundrobin', ['a', 'b', 'c'].map((id, i) => ({ id, name: id, elo: 2300 - i })), { rules, rated: true, schedule: 'single' }, 1, 1)
  const won = ['T20', 'S1', 'D20'].map((f, i) => ({ f, t: i, o: 0 })), ms: MatchDoc[] = []
  for (const f of allFixtures(c)) { const id = 'm' + ms.length, turned = ms.length === 1; ms.push(match(id, turned ? f.b! : f.a!, turned ? f.a! : f.b!, { compId: c.id, darts: won })); c = setResult(c, f.id, id, { kind: 'played', winner: turned ? 1 : 0, legs: turned ? [0, 1] : [1, 0], sets: [0, 0] }).comp }
  const d = pointDiffs(c, c.stages[0], ms); expect([...d.values()].reduce((a, b) => a + b, 0)).toBe(0)
  for (const e of c.entries) expect(d.get(e.id)).toBe(allFixtures(c).reduce((n, f) => n + (f.a !== e.id && f.b !== e.id ? 0 : (f.outcome!.winner === 0 ? f.a : f.b) === e.id ? 101 : -101), 0))
  const w = withdraw(c, 'c'); expect(pointDiffs(w, w.stages[0], ms).get('c')).toBe(0)
})
