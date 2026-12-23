import { describe as D, expect, it } from 'vitest'
import { decidesNext, replay } from '../src/domain/match'
import { eloTable } from '../src/domain/rating'
import { brandFlag, flagOf, parseFlag } from '../src/domain/brands'
import { createCompetition, allFixtures } from '../src/domain/competition'
import type { MatchDoc, Player } from '../src/domain/types'
import { R, seq } from './x01.test'

const leg = (w: 0 | 1, st: 0 | 1) => w === st ? 'D20' : 'M M M D20'
D('tied matches', () => {
  it('the bull-off decides who starts the final leg', () => {
    const rules = R({ start: 40, legsToWin: 2 }), two = seq([leg(0, 0), leg(1, 1)].join(' '))
    const st = replay(rules, 0, two)
    expect([decidesNext(rules, st.setsWon, st.setLegs), st.toThrow]).toEqual([true, 0])
    const won = replay({ ...rules, decider: 1 }, 0, [...two, ...seq('D20')])
    expect([won.legs[2].starter, won.winner]).toEqual([1, 1])
  })
  it('a decider set earlier does not touch other legs', () => { expect(replay(R({ start: 40, legsToWin: 2, decider: 1 }), 0, seq('D20')).toThrow).toBe(1); expect(replay(R({ start: 40, legsToWin: 2, decider: 1 }), 0, seq('M')).legs[0].starter).toBe(0) })
  it('sets: only the last leg of the last set', () => {
    const r = R({ legsToWin: 3, setsToWin: 2 })
    expect([decidesNext(r, [1, 0], [2, 2]), decidesNext(r, [1, 1], [2, 2]), decidesNext({ ...r, winByTwo: true }, [1, 1], [2, 2]), decidesNext({ ...r, winByTwo: true }, [1, 1], [5, 5]), decidesNext(R(), [0, 0], [0, 0])]).toEqual([false, true, false, true, false])
  })
  it('a draw can go on for one leg or be settled at the bull', () => {
    const rules = R({ start: 40, fixedLegs: 2 }), d = seq([leg(0, 0), leg(1, 1)].join(' '))
    expect(replay(rules, 0, d).winner).toBe('draw')
    const more = { ...rules, extra: 1 as const }, open = replay(more, 0, [...d])
    expect([open.over, open.toThrow]).toEqual([false, 1])
    expect(replay(more, 0, [...d, ...seq('D20')])).toMatchObject({ over: true, winner: 1, legsWon: [1, 2] })
    expect(replay({ ...rules, shootout: 0 }, 0, [...d]).winner).toBe(0)
  })
  it('a bull-off win stays a draw for Elo', () => {
    const P = (id: string) => ({ id, name: id, startElo: 2300 }) as Player
    const m = { id: 'm', rules: { start: 501, in: 'straight', out: 'double', legsToWin: 1, setsToWin: 1, fixedLegs: 2, shootout: 0 }, sides: [{ playerId: 'a', name: 'a', setup: 1 }, { playerId: 'b', name: 'b', setup: 1 }], starter: 0, status: 'final', rated: true, finalSeq: 1, finishedAt: 1, darts: seq(['T20 T20 T20', 'M M M', 'T20 T20 T20', 'M M M', 'T20 T19 D12', 'T20 T20 T20', 'M M M', 'T20 T20 T20', 'M M M', 'T20 T19 D12'].join(' ')) } as unknown as MatchDoc
    expect(replay(m.rules, 0, m.darts).winner).toBe(0)
    expect(eloTable([P('a'), P('b')], [m]).rating.get('a')).toBe(2300)
  })
})
D('flags', () => {
  it('follow the brand unless chosen', () => {
    expect([brandFlag('SHOT'), brandFlag('Shot Darts'), brandFlag('Target Japan'), brandFlag('Bull\'s'), brandFlag('Misc'), flagOf({ brand: 'Target' }), flagOf({ brand: 'Target', flag: 'DE' }), flagOf({ brand: 'Target', flag: 'NONE' })]).toEqual(['NZ', 'NZ', 'JP', 'NL', undefined, 'GB-ENG', 'DE', undefined])
    expect([brandFlag('One80'), brandFlag('ONE80 Darts'), brandFlag('Caliburn')]).toEqual(['DE', 'DE', 'CN'])
    expect([parseFlag('de'), parseFlag('England'), parseFlag('USA'), parseFlag('GB-ENG'), parseFlag('xx')]).toEqual(['DE', 'GB-ENG', 'US', 'GB-ENG', undefined])
  })
})
D('leagues picked by hand', () => {
  it('keep the chosen sets and put the rest on the waiting list', () => {
    const s = Array.from({ length: 14 }, (_, i) => ({ id: 'p' + i, name: 'p' + i, elo: 2000 - i })), low = s.slice(8).map(x => x.id), top = s.slice(0, 6).map(x => x.id)
    const c = createCompetition('L', 'league', s, { rules: R({ legsToWin: 2 }), rated: true, schedule: 'single', divisions: 2, size: 6 }, 1, 1, [low, top])
    expect([c.entries.filter(e => e.division === 0).map(e => e.id), c.waitlist, allFixtures(c).length]).toEqual([low, ['p6', 'p7'], 30])
  })
})
