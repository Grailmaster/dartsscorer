import { describe as D, expect, it } from 'vitest'
import { TOP_SETTLED, topSamples, topTable } from '../src/domain/rating'
import type { Dart } from '../src/domain/match'
import type { MatchDoc, Player } from '../src/domain/types'
import { rng } from '../src/domain/util'
import { R } from './x01.test'

const DAY = 864e5
/** One 501 leg. Each side hits treble 20 with its own chance while scoring and always finishes from 170 in the same way. */
function match(id: string, day: number, a: string, b: string, treble: [number, number], r: () => number): MatchDoc {
  const darts: Dart[] = [], rest = [501, 501], t = Date.UTC(2026, 0, 1, 12) + day * DAY
  for (let s = 0; ; s = 1 - s) {
    for (let i = 0; i < 3; i++) {
      const x = rest[s], v = r()
      const f = x > 180 || (x > 170 && i > 0) ? v < treble[s] ? 'T20' : v < 0.45 + treble[s] / 2 ? 'S20' : v < 0.7 ? 'S5' : 'S1' : x > 60 ? 'S20' : x > 40 ? 'S' + (x - 40) : x % 2 ? 'S1' : 'D' + x / 2
      const n = Number(f.slice(1)) * (f[0] === 'T' ? 3 : f[0] === 'D' ? 2 : 1)
      darts.push({ f, t, o: 0 } as Dart); rest[s] -= n
      if (rest[s] === 0) return { id, rules: R(), sides: [{ playerId: a, name: a, setup: 1 }, { playerId: b, name: b, setup: 1 }], starter: 0, status: 'final', rated: true, darts, redo: [], ack: 1, mult: 'S', createdAt: t, finishedAt: t, finalSeq: Number(id), revision: 1 }
    }
  }
}
const player = (id: string, legacy?: Player['legacy']): Player => ({ id, name: id, active: true, startElo: 1500, eloSource: 'estimated', setups: [], createdAt: 0, legacy })

D('TOP', () => {
  it('counts only visits that start above 170', () => {
    const m = match('1', 0, 'a', 'b', [0, 0], rng(1)), [s] = topSamples(m)
    let rest = 501, visits = 0, points = 0
    for (let i = 0; i < m.darts.length && rest > 170; i += 6) { const p = m.darts.slice(i, i + 3).reduce((n, d) => n + Number(d.f.slice(1)) * (d.f[0] === 'T' ? 3 : 1), 0); visits++; points += p; rest -= p }
    expect(s).toHaveLength(1); expect([s[0].visits, s[0].points]).toEqual([visits, points])
  })
  it('compares sets fairly when they were used in good and bad times', () => {
    // a is better than b, but a was mostly thrown in a weak month and b in a strong one. c links both.
    const r = rng(7), ms: MatchDoc[] = []; const skill: Record<string, number> = { a: 0.16, b: 0.12, c: 0.14 }
    for (let i = 0; i < 400; i++) {
      const strong = i >= 200, x = r() < 0.85 ? (strong ? 'b' : 'a') : strong ? 'a' : 'b', f = strong ? 0.06 : -0.06
      ms.push(match(String(i + 1), Math.floor(i / 10), x, 'c', [skill[x] + f, skill.c + f], r))
    }
    const t = topTable(['a', 'b', 'c'].map(x => player(x)), ms, 1e9).now, raw = (id: string) => { let p = 0, v = 0; for (const m of ms) topSamples(m).forEach((s, i) => { if (m.sides[i].playerId === id) for (const x of s) { p += x.points; v += x.visits } }); return p / v }
    expect(raw('a')).toBeLessThan(raw('b')); expect(t.get('a')!.value!).toBeGreaterThan(t.get('b')!.value!); expect(t.get('a')!.status).toBe('settled')
  })
  it('starts at the imported level, fades and respects the window', () => {
    const ps = [player('a', { first9: 60, ones: 12, darts: 3000 }), player('b', { first9: 50, ones: 16, darts: 3000 }), player('n')], none = topTable(ps, []).now
    expect(none.get('a')!.status).toBe('imported'); expect(none.get('a')!.value!).toBeGreaterThan(55); expect(none.get('b')!.value!).toBeLessThan(55); expect(none.has('n')).toBe(false)
    const r = rng(3), ms = Array.from({ length: 150 }, (_, i) => match(String(i + 1), i % 9, 'a', 'b', [0.1, 0.2], r)), t = topTable(ps, ms, 2000), a = t.now.get('a')!, b = t.now.get('b')!
    expect(b.value!).toBeGreaterThan(a.value!); expect(a.darts).toBeGreaterThanOrEqual(2000); expect(a.darts).toBeLessThan(2040); expect(a.margin).toBeLessThan(none.get('a')!.margin)
    const h = t.history('a'); expect(h).toHaveLength(150); expect(h.at(-1)!.top).toEqual(a); expect(h.find(x => x.top.status === 'settled')!.top.darts).toBeGreaterThanOrEqual(TOP_SETTLED)
  })
})
