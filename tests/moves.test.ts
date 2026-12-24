import { expect, test } from 'vitest'
import { moves, past } from '../src/domain/moves'
import type { MatchDoc, Player } from '../src/domain/types'

const get = (o: Record<string, number | null>) => (id: string) => o[id]
const player = (id: string, createdAt: number): Player => ({ id, name: id, active: true, startElo: 2300, eloSource: 'estimated', setups: [], createdAt })
const match = (id: string, finishedAt: number) => ({ id, finishedAt }) as MatchDoc

test('counts ranks gained and lost, and marks new entries', () => {
  expect([...moves(['a', 'b', 'c', 'd'], get({ a: 5, b: 9, c: 7, d: 6 }), get({ a: 9, b: 5, c: 7 }))]).toEqual([['a', -3], ['b', 2], ['c', 0], ['d', 'new']])
})
test('sets outside the list create no moves, and ties share a rank', () => {
  expect([...moves(['a', 'c'], get({ a: 5, b: 9, c: 7 }), get({ a: 5, b: 1, c: 7 }))]).toEqual([['a', 0], ['c', 0]])
  expect([...moves(['a', 'b', 'c'], get({ a: 5, b: 5, c: null }), get({ a: 5, b: 4, c: 9 }))]).toEqual([['a', 1], ['b', 2]])
})
test('goes back to the chosen time, or to the start while the history is shorter', () => {
  const ps = [player('a', 1), player('b', 25)], ms = [match('1', 10), match('2', 20), match('3', 30)]
  expect(past(ps, ms, 20)).toMatchObject({ players: [{ id: 'a' }], matches: [{ id: '1' }, { id: '2' }], at: 20, start: false })
  expect(past(ps, ms, 5)).toMatchObject({ players: [{ id: 'a' }], matches: [], at: 10, start: true })
  expect(past(ps, [], 5)).toBeNull()
})
