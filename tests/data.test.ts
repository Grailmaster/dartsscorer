import 'fake-indexeddb/auto'
import { beforeAll, describe as D, expect, it } from 'vitest'
import * as S from '../src/data/store'
import * as A from '../src/data/actions'
import { readXlsx, writeXlsx } from '../src/data/xlsx'
import { byCompany } from '../src/ui/picker'
import { fromSheets, toSheets } from '../src/data/archive'
import type { Sheet } from '../src/data/xlsx'
import { guess, plan, TEMPLATE, unused } from '../src/data/importList'
import { createCompetition, allFixtures } from '../src/domain/competition'
import { replay } from '../src/domain/match'
import { eloTable } from '../src/domain/rating'
import type { Player } from '../src/domain/types'
import { R } from './x01.test'

const P = (id: string, o: Partial<Player> = {}): Player => ({ id, name: 'Set ' + id, active: true, startElo: 1500, eloSource: 'estimated', setups: [{ version: 1, validFrom: '2026-01-01' }], createdAt: 1, ...o })
const m = (id: string) => S.get().matches.find(x => x.id === id)!
const throwAll = async (id: string, s: string) => { for (const f of s.split(' ')) await A.recordDart(id, f) }
beforeAll(async () => { await S.load(); await S.commit(() => ({ players: ['a', 'b', 'c', 'd'].map(x => P(x)) })) })
const NINE = 'T20 T20 T20 M M M T20 T20 T20 M M M T20 T19 D12', LOSE = 'M M M T20 T20 T20 M M M T20 T20 T20 M M M T20 T19 D12'

D('live match', () => {
  it('undo, redo, multiplier, leg summary and single confirmation', async () => {
    const id = await A.startMatch({ a: 'a', b: 'b', rules: R({ legsToWin: 2 }), starter: 0, rated: true })
    await expect(A.startMatch({ a: 'c', b: 'd', rules: R(), starter: 0, rated: true })).rejects.toThrow('Finish or abandon')
    await A.setMult(id, 'D'); expect(m(id).mult).toBe('D')
    await throwAll(id, 'S20 S20 S20'); expect(m(id).mult).toBe('S')
    let st = replay(m(id).rules, 0, m(id).darts); expect([st.rest[0], st.toThrow]).toEqual([441, 1])
    await A.undo(id); st = replay(m(id).rules, 0, m(id).darts); expect([st.rest[0], st.toThrow, st.dartsLeft]).toEqual([461, 0, 1])
    await A.redo(id); await A.undo(id); await A.undo(id); await A.undo(id); expect(m(id).darts.length).toBe(0)
    await throwAll(id, NINE); expect(A.waiting(m(id))).toBe(true)
    await A.recordDart(id, 'S1'); expect(m(id).darts.length).toBe(15)
    await A.undo(id); expect(A.waiting(m(id))).toBe(false); await A.redo(id); expect(A.waiting(m(id))).toBe(true)
    await A.nextLeg(id); await throwAll(id, LOSE)
    await Promise.all([A.confirmMatch(id), A.confirmMatch(id)])
    expect([m(id).status, m(id).finalSeq]).toEqual(['final', 1]); expect(eloTable(S.get().players, S.get().matches).rating.get('a')).toBe(1540)
  })
  it('B09/B14 a correction in a cup changes ratings and archives the final', async () => {
    const c = createCompetition('Cup', 'cup', S.get().players.map(p => ({ id: p.id, name: p.name, elo: 1500 })), { rules: R(), rated: true }, 1, 1)
    await A.saveComp(c)
    const comp = () => S.get().comps[0], ids: string[] = []
    for (let i = 0; i < 3; i++) { const f = allFixtures(comp())[i]; const id = await A.startMatch({ a: f.a!, b: f.b!, rules: R(), starter: 0, rated: true, comp: comp(), fixtureId: f.id }); await throwAll(id, NINE); await A.confirmMatch(id); ids.push(id) }
    expect(comp().status).toBe('completed')
    const fix = await A.correctMatch(ids[0]); for (let i = 0; i < 15; i++) await A.undo(fix)
    await throwAll(fix, LOSE); expect(A.correctionImpact(m(fix))).toEqual([ids[2]])
    await A.confirmMatch(fix)
    expect(m(ids[2]).status).toBe('void'); expect(m(ids[0]).revision).toBe(2); expect(comp().status).toBe('active'); expect(m(fix)).toBeUndefined()
    const f = allFixtures(comp())[2]; expect(f.a).toBe(allFixtures(comp())[0].b)
  })
})
D('archive', () => {
  it('B12 round trip with photo, live match and inactive set', async () => {
    await S.commit(() => ({ players: [P('z', { active: false, photoId: 'img', notes: 'ä & <b> "x"' })], assets: [{ id: 'img', mime: 'image/jpeg', data: 'data:' + 'QUJD'.repeat(20000) }] }))
    const id = await A.startMatch({ a: 'a', b: 'b', rules: R(), starter: 1, rated: true }); await throwAll(id, 'T20 S11'); await A.setMult(id, 'D')
    const d = S.dataset(), sheets = toSheets(d, 'snap', 'test'), back = fromSheets(readXlsx(writeXlsx(sheets)))
    for (const k of ['players', 'comps', 'matches', 'assets', 'settings'] as const) expect(JSON.parse(JSON.stringify(back.data[k])), k).toEqual(JSON.parse(JSON.stringify(d[k])))
    const cut = sheets.map(s => s.name === 'AssetChunks' ? { ...s, rows: s.rows.slice(0, -1) } : s); expect(() => fromSheets(cut)).toThrow('AssetChunks')
    const bent = sheets.map(s => s.name === 'Darts' ? { ...s, rows: s.rows.map((r, i) => i === 1 ? r.map((c, j) => j === 6 ? 'S1' : c) : r) } : s); expect(() => fromSheets(bent)).toThrow('changed or damaged')
    await S.replaceAll(back.data); expect(m(id).darts.length).toBe(2); expect((await S.previousDataset())!.data.players.length).toBe(5)
    // A backup from before the wider Elo scale is converted once, not twice.
    const { eloScale: _, ...meta } = S.dataset().meta, before = { ...S.dataset(), meta, players: S.get().players.map(p => ({ ...p, startElo: 1650 })), comps: S.get().comps.map(c => ({ ...c, entries: c.entries.map(e => ({ ...e, elo: 1350 })) })) }
    const up = S.rescale(before); expect(new Set(up.players.map(p => p.startElo))).toEqual(new Set([2800])); expect(up.comps[0].entries[0].elo).toBe(1800); expect(S.rescale(up)).toBe(up)
    await S.replaceAll(before); expect(S.get().players[0].startElo).toBe(2800); const again = fromSheets(toSheets(S.dataset(), 's2', 'test')); await S.replaceAll(again.data); expect(S.get().players[0].startElo).toBe(2800)
  })
})
D('player list', () => {
  it('sorts the picker by company, then by name', () => {
    const l = [P('1', { name: 'T-Rob 10', brand: 'Target' }), P('2', { name: 'Zed' }), P('3', { name: 'T-Rob 9', brand: 'target' }), P('4', { name: 'W-A', brand: 'Winmau' }), P('5', { name: 'H-Z', brand: 'Harrows' })]
    expect(l.sort(byCompany).map(p => p.id)).toEqual(['5', '3', '1', '4', '2'])
  })
  it('template, second import and errors (B13)', () => {
    const s = readXlsx(writeXlsx([TEMPLATE])), g = guess(s), one = plan(s[0], g, 'seedRank', [], 0)
    expect(one.map(r => [r.name, Math.round(r.player!.startElo), r.player!.active])).toEqual([['Falcon 23g', 2400, true], ['Nova 24g', 2300, true], ['Orion 22g', 1800, false]])
    expect(plan(s[0], g, 'seedRank', one.map(r => r.player!), 0).map(r => r.status)).toEqual(['update', 'update', 'update'])
    const own: Sheet = { name: 'S', rows: [['Player Name', 'First 9Avg', 'No.1', 'No. 5', 'Min', '20/19 Rate', 'Colour'], ['A', 60, 16, 15, 18, 52, 'red'], ['B', 60, 12, 14, 21, 48, 'blue'], ['C', 50, 12, null, null, 60, null], ['D', null, null, null, null, null, null]] }, og = guess([own]), first = plan(own, og, 'combined', [], 0)
    expect(first.map(r => Math.round(r.player!.startElo))).toEqual([2800, 2300, 1800, 2300]); expect(first[0].player!.legacy).toEqual({ first9: 60, ones: 16, fives: 15, fewest: 18, hit2019: 52 }); expect(unused(own, og)).toEqual(['Colour'])
    const kept = first.map(r => ({ ...r.player!, startElo: 1400 })); expect(plan(own, og, 'combined', kept, 0, new Set([kept[0].id])).map(r => Math.round(r.player!.startElo))).toEqual([1400, 2300, 1800, 1400])
    const grips = (v: (string | number | null)[]): Sheet => ({ name: 'S', rows: [['Player Name', 'Grip'], ...v.map((g, i) => ['G' + i, g])] }), g1 = grips([3, 5, null, 7]), gm = guess([g1]), in1 = plan(g1, gm, 'none', [], 0)
    expect(in1.map(r => r.player!.grip)).toEqual([3, 5, undefined, undefined]); expect(in1[3].message).toContain('1 to 5')
    const edited = in1.map(r => ({ ...r.player!, grip: 4 })), in2 = plan(grips([3, null, 2, 4]), gm, 'none', edited, 0); expect(in2.map(r => r.player!.grip)).toEqual([4, 4, 4, 4]); expect(in2[0].message).toContain('list: 3')
    expect(plan(grips([2.75, '3,25', '1.5', 2.8]), gm, 'none', [], 0).map(r => r.player!.grip)).toEqual([2.75, 3.25, 1.5, 2.75])
    // 4 may come from an import that rounded 3.75. A level that differs by more was set by hand.
    expect(plan(grips([3.75, 3.25, 4, 4.25]), gm, 'none', edited, 0).map(r => r.player!.grip)).toEqual([3.75, 4, 4, 4.25])
    const dup = { ...s[0], rows: [...s[0].rows, ['falcon 23G'], [null, 'Target']] }; expect(plan(dup, g, 'none', [], 0).slice(3).map(r => r.message)).toEqual(['Players, row 5: same name as row 2', 'Players, row 6: no player name'])
  })
})
