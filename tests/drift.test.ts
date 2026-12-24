import { describe as D, expect, it } from 'vitest'
import { driftTable, gripLink } from '../src/domain/drift'
import type { MatchDoc, Player } from '../src/domain/types'
import { R } from './x01.test'

/** `a` repeats its visits until just above 170 and then finishes 1, D... `b` always scores 60 less often and never wins. */
const match = (id: number, cycle: string[]): MatchDoc => {
  const darts: { f: string; t: number; o: number }[] = [], add = (f: string) => darts.push({ f, t: id, o: 0 })
  let rest = 501, i = 0
  const pts = (f: string) => f === 'M' ? 0 : Number(f.slice(1)) * (f[0] === 'T' ? 3 : f[0] === 'D' ? 2 : 1)
  while (rest > 170) { for (let k = 0; k < 3; k++) { const f = cycle[i++ % cycle.length]; add(f); rest -= pts(f) } add('S7'); add('S3'); add('M') }
  // Below 170: many darts in 1 that must not count.
  while (rest > 62) { add('S1'); add('S20'); add('S1'); rest -= 22; add('M'); add('M'); add('M') }
  const gap = rest - 40; for (const f of gap > 20 ? ['S20', 'S' + (gap - 20)] : ['S' + gap, 'M']) add(f)
  add('D20')
  return { id: String(id), rules: R(), sides: [{ playerId: 'a', name: 'a', setup: 1 }, { playerId: 'b', name: 'b', setup: 1 }], starter: 0, status: 'final', rated: false, darts: darts as MatchDoc['darts'], redo: [], ack: 1, mult: 'S', createdAt: id, finishedAt: id, finalSeq: id, revision: 1 }
}
const player = (id: string, legacy?: Player['legacy']): Player => ({ id, name: id, active: true, startElo: 1500, eloSource: 'estimated', setups: [], createdAt: 0, legacy })
const many = (n: number, cycle: string[], from = 1) => Array.from({ length: n }, (_, i) => match(from + i, cycle))

D('drift', () => {
  it('counts 5 and 7 as left, 1 and 3 as right, only above 170', () => {
    const t = driftTable([player('a'), player('b')], many(20, ['S20', 'S5', 'S20', 'T20', 'S1', 'S5']))
    const a = t.get('a')!, b = t.get('b')!
    expect(a.at20[0]).toBeGreaterThan(1.7 * a.at20[1]); expect(a.at19).toEqual([0, 0]); expect(a.side).toBe('left')
    expect(b.at19[0]).toBe(b.at19[1]); expect(b.side).toBeNull()
  })
  it('calls a side only with enough darts, and forgets old darts', () => {
    const right = ['S20', 'S1', 'S20', 'T20', 'S1', 'S20'], left = ['S20', 'S5', 'S20', 'T20', 'S5', 'S20'], ps = [player('a')]
    expect(driftTable(ps, many(2, right)).get('a')!.side).toBeNull(); expect(driftTable(ps, many(30, right)).get('a')!.side).toBe('right')
    const both = [...many(100, right), ...many(100, left, 101)]; expect(driftTable(ps, both, 2000).get('a')!.side).toBe('left')
  })
  it('relates grip to drift', () => {
    const ps = Array.from({ length: 15 }, (_, i) => player('p' + i)).map((p, i) => ({ ...p, grip: 1 + (i % 5), legacy: { fives: 14 - (i % 5) + (i % 3), ones: 14 + (i % 5), darts: 2000 } }))
    const x = gripLink(ps, driftTable(ps, [])); expect(x.verdict).toBe('right'); expect(x.slope!).toBeCloseTo(0.02, 2); expect(x.rows.map(r => r.sets)).toEqual([3, 3, 3, 3, 3])
    const fine = ps.map((p, i) => ({ ...p, grip: Math.min(5, p.grip + (i % 4) / 4) })), y = gripLink(fine, driftTable(fine, [])); expect(y.sets).toBe(15); expect(y.rows.reduce((n, r) => n + r.sets, 0)).toBe(15); expect(y.verdict).toBe('right')
    expect(gripLink(ps.slice(0, 9), driftTable(ps, [])).verdict).toBe('few')
    const flat = ps.map((p, i) => ({ ...p, grip: 1 + ((i * 7) % 4) })).map((p, i) => ({ ...p, legacy: { fives: 12 + (i % 3), ones: 14 - (i % 4), darts: 2000 } })); expect(gripLink(flat, driftTable(flat, [])).verdict).toBe('none')
  })
  it('uses the imported list as a first hint', () => {
    const t = driftTable([player('a', { ones: 19, fives: 11, darts: 2000 }), player('b', { ones: 15, fives: 14, darts: 2000 }), player('c')], [])
    expect([t.get('a')!.side, t.get('a')!.source]).toEqual(['right', 'list']); expect(t.get('b')!.side).toBeNull(); expect(t.has('c')).toBe(false)
  })
})
