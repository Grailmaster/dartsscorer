import { expect, test } from 'vitest'
import { reaction } from '../src/domain/crowd'
import type { Field } from '../src/domain/x01'
import type { Rules } from '../src/domain/match'

const R: Rules = { start: 501, in: 'straight', out: 'double', legsToWin: 1, setsToWin: 1 }
const after = (fields: string, rules: Partial<Rules> = {}) => reaction({ rules: { ...R, ...rules }, starter: 0, darts: fields.split(' ').map((f, i) => ({ id: String(i), f: f as Field, at: i })) as never })
const M = 'M M M', T = 'T20 T20 T20'

test('high scores', () => {
  expect(after(T)!.sound).toBe('roar-180'); expect(after('T20 T20 S20')!.sound).toBe('applause-short')
  expect(after('T20 T20 S19')).toBeNull(); expect(after('T20 T20')).toBeNull()
})
test('a laugh for single 1, 5 and 20 in any order, not for another 26', () => {
  for (const v of ['S20 S1 S5', 'S1 S5 S20', 'S5 S20 S1']) expect(after(v)!.sound).toBe('crowd-laugh')
  expect(after('S20 S3 S3')).toBeNull(); expect(after('S20 T1 S5')).toBeNull(); expect(after('S20 S1 S5 S1')).toBeNull()
})
test('finishes', () => {
  const two = { legsToWin: 2 }
  expect(after('D20', { ...two, start: 40 as never })).toBeNull()
  expect(after('T20 S20 D10', { ...two, start: 100 as never })).toEqual({ sound: 'applause-short', group: 'crowdFinishes' })
  expect(after('T20 T20 DB', { ...two, start: 170 as never })!.sound).toBe('applause-big')
  expect(after('D20', { start: 40 as never })!.sound).toBe('applause-big')
})
test('near misses', () => {
  const at = (v: string, more = {}) => after(v, { start: 40 as never, ...more })
  expect(at('S20 S19')!.sound).toBe('crowd-aww')
  expect(at(M)!.sound).toBe('crowd-aww')
  // Only one dart at the double, or a leg that does not decide the match.
  expect(at('S1 S2 M')).toBeNull(); expect(at(M, { legsToWin: 2 })).toBeNull()
  expect(at(`D20 ${M}`, { legsToWin: 2 })).toBeNull()
  expect(at(`${M} D20 M M M D20 D20`, { legsToWin: 3 })).toBeNull()
})
