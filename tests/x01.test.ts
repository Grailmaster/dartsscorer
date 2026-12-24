import { describe as D, expect, it } from 'vitest'
import { throwDart, parseField, FIELDS } from '../src/domain/x01'
import { advise, canFinish, routes, validRoute } from '../src/domain/checkout'
import { attempts, editDart, legRange, replay, type Dart, type Rules } from '../src/domain/match'

export const R = (o: Partial<Rules> = {}): Rules => ({ start: 501, in: 'straight', out: 'double', legsToWin: 1, setsToWin: 1, ...o })
export const seq = (s: string): Dart[] => s.trim().split(/\s+/).map(x => { const [f, a] = x.split('>'); return { f, ...(a ? { a } : {}), t: 0, o: 0 } })
/** One visit from a given rest, by playing a match that starts there. */
const from = (rest: number, s: string, o: Partial<Rules> = {}) => replay(R({ start: rest, ...o }), 0, seq(s))

D('board tests A01–A15', () => {
  it('A01 double in', () => { const m = from(501, 'S20 D10 T20', { in: 'double' }); expect([m.legs[0].visits[0].scored, m.rest[0], m.opened[0]]).toEqual([80, 421, true]) })
  it('A02 master in', () => { expect(from(301, 'S1 T19 D20', { in: 'master' }).rest[0]).toBe(204) })
  it('A03 bust on 1', () => { const m = from(40, 'S20 S19'); const v = m.legs[0].visits[0]; expect([v.outcome, m.rest[0], v.darts.length, m.toThrow]).toEqual(['bust', 40, 2, 1]) })
  it('A04 T20 from 60', () => { expect((['master', 'straight', 'double'] as const).map(out => throwDart(60, true, 'T20', 'straight', out).outcome)).toEqual(['win', 'win', 'bust']) })
  it('A05 bull from 50', () => { expect(from(50, 'DB').over).toBe(true); expect(from(50, 'SB SB').legs[0].visits[0].outcome).toBe('bust') })
  it('A06 rest 2', () => { const m = from(2, 'S1 S1', { out: 'straight' }); expect([m.over, m.used]).toEqual([true, 2]); expect(from(2, 'S1').legs[0].visits[0].outcome).toBe('bust') })
  it('A07 170 and 169', () => { expect(routes(170, 3, 'double')).toEqual([['T20', 'T20', 'DB']]); expect(canFinish(169, 3, 'double')).toBe(false); expect(canFinish(49, 1, 'double')).toBe(false) })
  it('A08 automatic change', () => { const a = from(501, 'T20 T20 T20'), b = from(501, 'M M M'); expect([a.rest[0], a.toThrow, b.rest[0], b.toThrow]).toEqual([321, 1, 501, 1]) })
  it('A09 attempts', () => { const m = from(40, 'S20>D20 D10>D10'); expect(attempts(m.legs[0].visits[0], 'double')).toMatchObject({ known: true, tries: 2, hit: true }); expect(from(40, 'S20>D20').rest[0]).toBe(20) })
  it('A12 best of 5', () => {
    const leg = (w: 0 | 1, st: 0 | 1) => w === st ? 'D20' : 'M M M D20'
    const m = replay(R({ start: 40, legsToWin: 3 }), 0, seq([leg(0, 0), leg(1, 1), leg(0, 0), leg(0, 1), 'D20'].join(' ')))
    expect([m.legsWon, m.over, m.winner, m.legs.length]).toEqual([[3, 1], true, 0, 4])
  })
  it('A14/C08 121 route', () => { const m = from(121, 'T20 S11'); expect([m.rest[0], m.dartsLeft]).toEqual([50, 1]); expect(advise(50, 1, 'double')!.route).toEqual(['DB']) })
})
D('scoring input C tests', () => {
  it('C02 three singles', () => { const m = from(501, 'S20 S20 S20'); expect(m.legs[0].visits[0].darts.map(d => d.rest)).toEqual([481, 461, 441]); expect(m.toThrow).toBe(1) })
  it('C05 undo returns to dart three', () => { const m = replay(R(), 0, seq('S20 S20 S20').slice(0, -1)); expect([m.rest[0], m.toThrow, m.dartsLeft]).toEqual([461, 0, 1]) })
  it('C07 unknown target is judged from the score', () => {
    const t = (rest: number, s: string, out: 'double' | 'straight' = 'double') => attempts(from(rest, s, { out }).legs[0].visits[0], out)
    expect(t(40, 'S20 D10')).toMatchObject({ known: true, guessed: true, tries: 2, hit: true, targets: ['D20', 'D10'] })
    expect(t(32, 'M M M')).toMatchObject({ tries: 3, hit: false, targets: ['D16', 'D16', 'D16'] })
    expect(t(40, 'S20>S20 D10')).toMatchObject({ guessed: false, tries: 1 })
    expect(t(50, 'S10 D20').targets).toEqual(['D20']); expect(t(50, 'SB M').targets).toEqual(['DB']); expect(t(50, 'M').targets).toEqual(['DB'])
    expect(t(32, 'D20')).toMatchObject({ tries: 1, hit: false }); expect(t(60, 'S19 S1')).toMatchObject({ chance: false, tries: 0 })
    expect(t(20, 'S1 S19', 'straight').known).toBe(false)
  })
})
D('routes', () => {
  it('every double-out finish is legal and complete', () => {
    const none = [169, 168, 166, 165, 163, 162, 159]
    for (let n = 2; n <= 170; n++) {
      expect(canFinish(n, 3, 'double'), String(n)).toBe(!none.includes(n))
      for (const r of routes(n, 3, 'double')) expect(validRoute(n, r, 'double'), `${n} ${r}`).toBe(true)
    }
    expect(routes(121, 3, 'double')[0]).toEqual(['T20', 'S11', 'DB'])
    expect(routes(40, 3, 'double')[0]).toEqual(['D20'])
    expect(routes(110, 2, 'double')[0]).toEqual(['T20', 'DB'])
  })
  it('straight out can finish 1', () => { expect(routes(1, 3, 'straight')[0]).toEqual(['S1']) })
  it('set-up leaves a finish', () => { expect(advise(49, 1, 'double')).toMatchObject({ kind: 'setup', route: ['S9'], leaves: 40 }); expect(advise(169, 3, 'double')!.kind).toBe('setup') })
  it('63 fields and typed codes', () => { expect(FIELDS.length).toBe(63); expect(['s20', '20', '25', 'bull', 'm', 'T21', 'x'].map(parseField)).toEqual(['S20', 'S20', 'SB', 'DB', 'M', null, null]) })
})
D('sets', () => {
  it('B06 world final length', () => { expect(legRange(R({ setsToWin: 7, legsToWin: 3, winByTwo: true }))).toEqual([21, 71]) })
  it('starter alternates by set and leg', () => {
    const m = replay(R({ start: 40, legsToWin: 2, setsToWin: 2 }), 0, seq('D20 M M M D20 M M M D20'))
    expect(m.legs.map(l => [l.set, l.starter])).toEqual([[0, 0], [0, 1], [1, 1]])
    expect(m.setsWon).toEqual([1, 0])
  })
  it('sudden death at 5–5', () => {
    const r = R({ start: 40, legsToWin: 3, setsToWin: 2, winByTwo: true })
    let d: Dart[] = []
    const win = (s: 0 | 1) => { const st = replay(r, 0, d).toThrow; d = [...d, ...seq(st === s ? 'D20' : 'M M M D20')] }
    ;[0, 0, 0, 1, 1, 1].forEach(s => win(s as 0 | 1))
    ;[0, 1, 0, 1, 0, 1, 0, 1, 0, 1].forEach(s => win(s as 0 | 1))
    expect(replay(r, 0, d).over).toBe(false); win(1)
    expect([replay(r, 0, d).over, replay(r, 0, d).winner]).toEqual([true, 1])
  })
  it('fixed legs can draw', () => { expect(replay(R({ start: 40, fixedLegs: 2 }), 0, seq('D20 D20')).winner).toBe('draw') })
  it('edit reports moved darts', () => {
    expect(editDart(R(), 0, seq('S20 S20 S20 S1'), 0, { f: 'T20' }).conflict).toBe(0)
    expect(editDart(R({ start: 40 }), 0, seq('S1 S1 S1 S1'), 0, { f: 'D20' }).conflict).toBe(3)
  })
})
