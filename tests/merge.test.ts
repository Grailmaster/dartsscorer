import { describe as D, expect, it } from 'vitest'
import { merge3, read, reconcile, toBase, toFiles, write, type Base, type Files } from '../src/data/merge'
import { allFixtures, createCompetition, setResult } from '../src/domain/competition'
import type { Competition, MatchDoc, Player } from '../src/domain/types'
import { R } from './x01.test'

const P = (id: string, o: Partial<Player> = {}): Player => ({ id, name: 'Set ' + id, active: true, startElo: 2300, eloSource: 'estimated', setups: [], createdAt: 1, ...o })
const M = (id: string, o: Partial<MatchDoc> = {}): MatchDoc => ({ id, rules: R(), sides: [{ playerId: 'a', name: 'a', setup: 1 }, { playerId: 'b', name: 'b', setup: 1 }], starter: 0, status: 'final', rated: true, darts: [], redo: [], ack: 0, mult: 'S', createdAt: 1, finishedAt: 1, finalSeq: 1, revision: 1, ...o })
const L = (o: { players?: Player[]; comps?: Competition[]; matches?: MatchDoc[] }) => ({ players: [], comps: [], matches: [], assets: [], lastPlayers: [], ...o })
const online = (o: Parameters<typeof L>[0]): Files => { const f = toFiles(L(o)); return Object.fromEntries(Object.entries(f).map(([p, r]) => [p, read(write(r))])) }
const base = (o: Parameters<typeof L>[0]): Base => Object.fromEntries(Object.entries(online(o)).map(([p, r]) => [p, toBase(p, r)]))

D('sync merge', () => {
  it('takes changes from both devices', () => {
    const was = P('a', { shaft: 'x' })
    const c = reconcile(L({ players: [{ ...was, grip: 4 }, P('b')] }), online({ players: [{ ...was, shaft: 'y' }, P('c')] }), base({ players: [was] }))!
    expect(c.players!.map(p => [p.id, p.grip, p.shaft])).toEqual([['a', 4, 'y'], ['c', undefined, undefined]])
  })
  it('does nothing if both are equal, whatever the order of the fields', () => { const p = P('a'); expect(reconcile(L({ players: [p] }), { 'players.json': { a: Object.fromEntries(Object.entries(p).reverse()) as unknown as Player } }, {})).toBeNull() })
  it('joins the same set from two imports and keeps its matches', () => {
    const c = reconcile({ ...L({ players: [P('m1', { name: 'Falcon', grip: 3 }), P('m2', { name: 'Only here' })], matches: [M('x', { sides: [{ playerId: 'm1', name: 'Falcon', setup: 1 }, { playerId: 'm2', name: 'Only here', setup: 1 }] })] }), lastPlayers: ['m1', 'm2'] }, online({ players: [P('p1', { name: 'falcon' })] }), {})!
    expect([c.removePlayers, c.players!.map(p => [p.id, p.grip]), c.matches![0].sides.map(s => s.playerId), c.settings]).toEqual([['m1'], [['p1', 3]], ['p1', 'm2'], { lastPlayers: ['p1', 'm2'] }])
  })
  it('joins it also when the two are identical apart from the ID', () => { const c = reconcile(L({ players: [P('m1', { name: 'F' })] }), online({ players: [P('p1', { name: 'F' })] }), {})!; expect([c.removePlayers, c.players!.map(p => p.id)]).toEqual([['m1'], ['p1']]) })
  it('results of two devices in one league both count', () => {
    const c = createCompetition('L', 'roundrobin', ['a', 'b', 'c', 'd'].map((id, i) => ({ id, name: id, elo: 2300 - i })), { rules: R(), rated: true, schedule: 'single' }, 1, 1), [f, g] = allFixtures(c)
    const won = { kind: 'played' as const, winner: 0 as const, legs: [1, 0] as [number, number], sets: [0, 0] as [number, number] }, lost = { ...won, winner: 1 as const, legs: [0, 1] as [number, number] }
    const r = reconcile(L({ comps: [setResult(c, f.id, 'm1', won).comp] }), online({ comps: [setResult(c, g.id, 'm2', won).comp] }), base({ comps: [c] }))!
    expect(allFixtures(r.comps![0]).filter(x => x.outcome).map(x => x.matchId)).toEqual(['m1', 'm2'])
    const both = reconcile(L({ comps: [setResult(c, f.id, 'm1', won).comp], matches: [M('m1', { compId: c.id, fixtureId: f.id })] }), online({ comps: [setResult(c, f.id, 'm2', lost).comp], matches: [M('m2', { compId: c.id, fixtureId: f.id })] }), base({ comps: [c] }))!
    const fx = allFixtures(both.comps![0]).find(x => x.id === f.id)!
    expect([fx.matchId, fx.outcome]).toEqual(['m2', lost]); expect(both.matches!.find(m => m.id === 'm1')!.status).toBe('void')
  })
  it('a deleted tournament stays deleted with all its matches, on both sides', () => {
    const c = createCompetition('L', 'roundrobin', ['a', 'b', 'c', 'd'].map((id, i) => ({ id, name: id, elo: 2300 - i })), { rules: R(), rated: true, schedule: 'single' }, 1, 1), of = (id: string, o: Partial<MatchDoc> = {}) => M(id, { compId: c.id, ...o }), was = base({ comps: [c], matches: [of('m1'), M('q')] }), changed = { ...c, name: 'New name' }
    // Deleted online. This device has changed it and played on, and one match is still running.
    const here = reconcile(L({ comps: [changed], matches: [of('m1'), of('m2', { createdAt: 9e8 }), of('live', { status: 'live' }), M('q')] }), { 'tournaments.json': {}, ...online({ matches: [M('q')] }) }, was)!
    expect([here.removeComps, here.removeMatches!.sort(), here.comps, here.matches]).toEqual([[c.id], ['m1', 'm2'], [], []])
    // Deleted here. The other device has changed it and played on.
    expect(reconcile(L({ matches: [M('q')] }), online({ comps: [changed], matches: [of('m1'), of('m2'), M('q')] }), was)).toBeNull()
    // A tournament that only one side knows is new, not deleted.
    expect(reconcile(L({ comps: [c], matches: [of('m1')] }), { 'tournaments.json': {} }, {})).toBeNull(); expect(reconcile(L({}), online({ comps: [c] }), {})!.comps!.length).toBe(1)
  })
  it('archiving on one device keeps a result from the other', () => {
    const c = createCompetition('L', 'roundrobin', ['a', 'b', 'c', 'd'].map((id, i) => ({ id, name: id, elo: 2300 - i })), { rules: R(), rated: true, schedule: 'single' }, 1, 1), f = allFixtures(c)[0], played = setResult(c, f.id, 'm1', { kind: 'played', winner: 0, legs: [1, 0], sets: [0, 0] }).comp
    const r = reconcile(L({ comps: [{ ...c, archived: true }] }), online({ comps: [played] }), base({ comps: [c] }))!.comps![0]
    expect([r.archived, allFixtures(r)[0].matchId]).toEqual([true, 'm1'])
    expect(reconcile(L({ comps: [c] }), online({ comps: [{ ...c, archived: true }] }), base({ comps: [{ ...c, archived: true }] }))).toBeNull()
  })
  it('a running match is neither sent nor lost', () => { expect(toFiles(L({ matches: [M('x', { status: 'live' })] }))).toEqual({}) })
  it('a corrected result wins over the old one', () => { const r = reconcile(L({ matches: [M('x')] }), online({ matches: [M('x', { revision: 2, status: 'void' })] }), base({ matches: [M('x')] }))!; expect(r.matches![0].revision).toBe(2); expect(reconcile(L({ matches: [M('x', { revision: 2 })] }), online({ matches: [M('x')] }), base({ matches: [M('x')] }))).toBeNull() })
  it('lists of names', () => { expect(merge3(['a', 'b'], ['a', 'b', 'c'], ['b', 'd'])).toEqual(['b', 'd', 'c']) })
})
