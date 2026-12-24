import { expect, test } from 'vitest'
import { addHistory } from '../src/data/history'
import { guess, plan } from '../src/data/importList'
import type { Sheet } from '../src/data/xlsx'
import type { Player } from '../src/domain/types'
import { empty, first9, legRecords, numberRate, oldFigures, rate2019, trebleRate, withOld } from '../src/domain/stats'

const list: Sheet = { name: 'List', rows: [['Player Name', 'Name', 'First 9Avg', 'Thrown', '180s', 'Min', 'Triple Rate', '20/19 Rate', 'No.1', 'No. 5'], ['A-One', 'Alpha One', 60, 3000, 4, 14, 12, 50, 10, 15], ['B-Two', 'Beta Two', 50, 1000, 0, 21, 10, 40, 12, 12], ['C-Three', 'Gamma', 55, 1000, 1, 18, 11, 45, 12, 14]] }
const best: Sheet = { name: 'Winners', rows: [['Season', 'Winners', 'Runner-Up', '3rd', 'Pokal', 'Top Sets', 14, 15], [1, 'Alpha One', 'B-Two', null, null, null, 'A-One', 'A-One'], [2, null, null, null, 'C-Three', null, null, 'Nobody']] }
const cup: Sheet = { name: 'Season 2', rows: [['x', 'Pokal', 'Player A', 'Player B', 'Result'], [null, 'Game 1', 'A-One', 'B-Two', '2-1'], [null, null, 'Final', 'First to 3', null], [null, 'Game 1', 'C-Three', 'A-One', '3:2'], [null, 'Game 2', 'B-Two', 'C-Three', null]] }
const load = (sheets: Sheet[], old: Player[] = []) => { const m = guess(sheets), r = addHistory(sheets, plan(sheets[m.sheet], m, 'first9', old, 0), old); return { ...r, players: r.rows.map(x => x.player!) } }

test('reads best legs, season winners and cup results', () => {
  const { history, players: [a, b, c] } = load([list, best, cup])
  expect(history).toEqual({ results: 2, legs: 2, titles: 3, missed: ['Nobody (Winners)'] })
  expect(a.legacy).toMatchObject({ legs: [14, 15], titles: [{ season: 1, place: 1 }], cup: [{ season: 2, round: 'Game 1', rival: b.id, legs: [2, 1] }, { season: 2, round: 'Final', rival: c.id, legs: [2, 3] }] })
  expect(oldFigures(a)).toMatchObject({ played: 2, won: 1, legsW: 4, legsL: 4, fewest: 14 })
})
test('importing again counts nothing twice, and a shorter file keeps the history', () => {
  const one = load([list, best, cup]).players, two = load([list, best, cup], one).players
  expect(two).toEqual(one); expect(load([list], one).players).toEqual(one)
})
test('new darts are added to the Excel figures by weight', () => {
  const [a] = load([list, best, cup]).players
  const now = { ...empty(), played: 1, darts: 1000, f9: 720, f9Darts: 45, over: [0, 0, 0, 0, 0, 0, 2], fields: { T20: 200, S20: 200, S1: 300, S5: 300 } }
  const x = withOld(new Map([[a.id, now]]), [a]).get(a.id)!
  expect(first9(x)).toBeCloseTo((60 * 3000 + 48 * 1000) / 4000); expect(trebleRate(x)).toBeCloseTo((360 + 200) / 4000); expect(rate2019(x)).toBeCloseTo((1500 + 400) / 4000)
  expect(numberRate(x, 1)).toBeCloseTo((300 + 300) / 4000); expect(numberRate(x, 5)).toBeCloseTo((450 + 300) / 4000)
  // The app's own figures stay untouched.
  expect(first9(now)).toBe(48); expect('old' in now).toBe(false)
})
test('shortest legs start from the list', () => {
  const { players } = load([list, best, cup]), name = (id: string) => players.find(p => p.id === id)!.name
  expect(legRecords([], false, players).map(r => [r.rank, r.darts, name(r.playerId)])).toEqual([[1, 14, 'A-One'], [2, 15, 'A-One']])
  expect(legRecords([], true, players).map(r => [r.darts, name(r.playerId)])).toEqual([[14, 'A-One'], [18, 'C-Three'], [21, 'B-Two']])
})
