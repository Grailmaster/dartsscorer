import { expect, test } from 'vitest'
import { murmurFor, reaction, soundOf } from '../src/domain/crowd'
import { levelling, wav } from '../src/ui/crowd'
import type { Field } from '../src/domain/x01'
import type { Rules } from '../src/domain/match'

const R: Rules = { start: 501, in: 'straight', out: 'double', legsToWin: 1, setsToWin: 1 }
const after = (fields: string, rules: Partial<Rules> = {}) => reaction({ rules: { ...R, ...rules }, starter: 0, darts: fields.split(' ').map((f, i) => ({ id: String(i), f: f as Field, at: i })) as never })
const M = 'M M M', T = 'T20 T20 T20'

test('high scores', () => {
  expect(after(T)!.sound).toBe('180'); expect(after('T20 S20 S20')!.sound).toBe('100')
  expect(after('T20 S20 M')!.sound).toBe('80'); expect(after('T20 S19 M')).toBeNull(); expect(after('T20 T20')).toBeNull()
})
test('a laugh for single 1, 5 and 20 in any order, not for another 26', () => {
  for (const v of ['S20 S1 S5', 'S1 S5 S20', 'S5 S20 S1']) expect(after(v)!.sound).toBe('laugh')
  expect(after('S20 S3 S3')).toBeNull(); expect(after('S20 T1 S5')).toBeNull(); expect(after('S20 S1 S5 S1')).toBeNull()
})
test('finishes', () => {
  const two = { legsToWin: 2 }
  expect(after('D20', { ...two, start: 40 as never })).toBeNull()
  expect(after('T20 S20 D10', { ...two, start: 100 as never })).toEqual({ sound: '100', group: 'crowdFinishes' })
  expect(after('T20 T20 DB', { ...two, start: 170 as never })!.sound).toBe('fish')
  expect(after('D20', { start: 40 as never })!.sound).toBe('match')
})
test('near misses', () => {
  const at = (v: string, more = {}) => after(v, { start: 40 as never, ...more })
  expect(at('S20 S19')!.sound).toBe('aww')
  expect(at(M)!.sound).toBe('aww')
  // Only one dart at the double, or a leg that does not decide the match.
  expect(at('S1 S2 M')).toBeNull(); expect(at(M, { legsToWin: 2 })).toBeNull()
  expect(at(`D20 ${M}`, { legsToWin: 2 })).toBeNull()
  expect(at(`${M} D20 M M M D20 D20`, { legsToWin: 3 })).toBeNull()
})
test('file names tell the sound', () => {
  expect(['170 big fish.wav', '180.wav', 'crowd-laugh.wav', 'game finished.wav', 'plus 100 scores.wav', 'plus 80 scores.wav', 'crowd-aww.mp3', 'crowd-ambience.mp3', 'song.mp3'].map(soundOf)).toEqual(['fish', '180', 'laugh', 'match', '100', '80', 'aww', 'hall', null])
})
test('recordings get one loudness and a valid WAV header', () => {
  const tone = (a: number) => Float32Array.from({ length: 8000 }, (_, i) => a * Math.sin(i / 5))
  expect(levelling(tone(0.1), 8000) * 0.1).toBeCloseTo(levelling(tone(0.5), 8000) * 0.5, 3); expect(levelling(new Float32Array(10), 8000)).toBe(1)
  const w = wav(tone(1), 8000); expect(w.length).toBe(16044); expect(String.fromCharCode(...w.slice(0, 4), ...w.slice(8, 12))).toBe('RIFFWAVE')
})
test('the hall murmurs at the start and when a checkout would win the set or the match', () => {
  const at = (fields: string, rules: Partial<Rules> = {}) => murmurFor({ rules: { ...R, start: 201 as never, ...rules }, starter: 0, darts: fields ? fields.split(' ').map((f, i) => ({ id: String(i), f: f as Field, at: i })) as never : [] } as never)
  expect(at('')).toBe('start'); expect(at('S1')).toBe('')
  // 81 left for the first player, 201 for the second.
  const low = 'T20 S20 S20 M M M', now = at('T20 T20 M M M M')
  expect(at('T20 T20 M')).toBe(''); expect(now).not.toBe('')
  // The same visit keeps its name, a lost chance ends it, and the next visit gets a new one.
  expect(at('T20 T20 M M M M S1')).toBe(now); expect(at('T20 T20 M M M M M M')).toBe('')
  expect(at('T20 T20 M M M M M M M M M M')).not.toBe(now)
  // The first of two legs decides nothing; the second one does. Winning a set counts too.
  expect(at(low, { legsToWin: 2 })).toBe(''); expect(at(low, { setsToWin: 2 })).not.toBe('')
  expect(at(low, { in: 'double' })).toBe('')
})
