import { expect, test } from 'vitest'
import { cheapestPairs } from '../src/domain/matching'
import { rng } from '../src/domain/util'

/** Tries every pairing. */
function brute(n: number, c: (i: number, j: number) => bigint): bigint {
  const go = (left: number[]): bigint => left.length ? left.slice(1).map(j => c(left[0], j) + go(left.filter(x => x !== left[0] && x !== j))).reduce((a, b) => a < b ? a : b) : 0n
  return go(Array.from({ length: n }, (_, i) => i))
}
test('finds the cheapest complete pairing', () => {
  const r = rng(5)
  for (let k = 0; k < 1500; k++) {
    const n = 2 + 2 * Math.floor(r() * 4), top = k % 3 === 0 ? 3 : k % 3 === 1 ? 20 : 1e6
    const m = Array.from({ length: n }, () => Array.from({ length: n }, () => BigInt(Math.floor(r() * top)))), c = (i: number, j: number) => i < j ? m[i][j] : m[j][i]
    const p = cheapestPairs(n, c)
    p.forEach((x, i) => { expect(x).not.toBe(i); expect(p[x]).toBe(i) })
    expect(p.reduce((s, x, i) => i < x ? s + c(i, x) : s, 0n)).toBe(brute(n, c))
  }
})
