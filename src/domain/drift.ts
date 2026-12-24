import { replay } from './match'
import { inOrder, SCORING_ABOVE } from './rating'
import type { MatchDoc, Player } from './types'

/** Darts beside 20 and 19 in visits that start above 170, so darts at a double never count. */
interface Count { darts: number; at20: [number, number]; at19: [number, number] }
/** Left and right as seen from the oche. The 19 is at the bottom, so 7 is on its left and 3 on its right. */
const SIDES: Record<string, ['20' | '19', 0 | 1]> = { 5: ['20', 0], 1: ['20', 1], 7: ['19', 0], 3: ['19', 1] }
const cache = new WeakMap<MatchDoc, [Count[], Count[]]>()
function perLeg(m: MatchDoc): [Count[], Count[]] {
  const c = cache.get(m); if (c) return c
  const out: [Count[], Count[]] = [[], []]
  if (m.rules.in === 'straight') for (const leg of replay(m.rules, m.starter, m.darts).legs) for (const s of [0, 1] as const) {
    const n: Count = { darts: 0, at20: [0, 0], at19: [0, 0] }
    for (const v of leg.visits) if (v.side === s && v.before > SCORING_ABOVE) for (const d of v.darts) {
      n.darts++
      const hit = /^[SDT]/.test(d.f) ? SIDES[d.f.slice(1)] : undefined
      // Without a recorded target, 5 and 1 belong to the 20, and 7 and 3 to the 19.
      if (hit && (!d.a || d.a.slice(1) === hit[0])) n[hit[0] === '20' ? 'at20' : 'at19'][hit[1]]++
    }
    if (n.darts) out[s].push(n)
  }
  cache.set(m, out)
  return out
}

export type DriftSide = 'left' | 'right' | 'centre'
export interface Drift extends Count { left: number; right: number; side: DriftSide | null; source: 'app' | 'list' }
/** More to one side than chance allows (19 times out of 20), and by enough to matter. */
const lean = (left: number, right: number, darts: number, least: number): DriftSide | null =>
  Math.abs(right - left) >= least * darts && Math.abs(right - left) > 1.96 * Math.sqrt(left + right) ? right > left ? 'right' : 'left' : null

/** Drift of each set over its last `window` scoring darts. The imported 5s and 1s give a first hint until the app knows more. */
export function driftTable(players: Player[], matches: MatchDoc[], window = 2000): Map<string, Drift> {
  const legs = new Map<string, Count[]>(), out = new Map<string, Drift>()
  for (const m of inOrder(matches)) perLeg(m).forEach((l, i) => { const id = m.sides[i].playerId, x = legs.get(id); if (x) x.push(...l); else legs.set(id, [...l]) })
  for (const p of players) {
    const n: Count = { darts: 0, at20: [0, 0], at19: [0, 0] }, list = legs.get(p.id) ?? []
    for (let i = list.length - 1; i >= 0 && n.darts < window; i--) { n.darts += list[i].darts; for (const k of ['at20', 'at19'] as const) for (const j of [0, 1] as const) n[k][j] += list[i][k][j] }
    const left = n.at20[0] + n.at19[0], right = n.at20[1] + n.at19[1], side = n.darts >= 300 ? lean(left, right, n.darts, 0.02) : null
    const { ones, fives, darts } = p.legacy ?? {}
    if (side || n.darts >= 1000) out.set(p.id, { ...n, left: left / n.darts, right: right / n.darts, side: side ?? 'centre', source: 'app' })
    else if (ones !== undefined && fives !== undefined && darts) out.set(p.id, { ...n, left: fives / 100, right: ones / 100, side: lean(fives * darts / 100, ones * darts / 100, darts, 0.03), source: 'list' })
    else if (n.darts) out.set(p.id, { ...n, left: left / n.darts, right: right / n.darts, side: null, source: 'app' })
  }
  return out
}

/** Sets by whole grip level: `grip` 2 covers 2 to 2.75. */
export interface GripRow { grip: number; sets: number; drift: number; left: number; right: number }
export interface GripLink { rows: GripRow[]; sets: number; /** Change in drift per grip step, as a share of darts. */ slope: number | null; margin: number; verdict: 'few' | 'right' | 'left' | 'none' }
/** Relates grip level to drift, one point per set. Drift is right minus left, whatever its size. */
export function gripLink(players: Player[], drift: Map<string, Drift>): GripLink {
  const pts = players.flatMap(p => { const x = drift.get(p.id); return p.grip && x && (x.source === 'list' || x.darts >= 300) ? [{ g: p.grip, y: x.right - x.left, side: x.side }] : [] }), n = pts.length
  const rows = [1, 2, 3, 4, 5].flatMap(grip => { const l = pts.filter(p => Math.floor(p.g) === grip); return l.length ? [{ grip, sets: l.length, drift: l.reduce((a, p) => a + p.y, 0) / l.length, left: l.filter(p => p.side === 'left').length, right: l.filter(p => p.side === 'right').length }] : [] })
  const mg = pts.reduce((a, p) => a + p.g, 0) / n, my = pts.reduce((a, p) => a + p.y, 0) / n, sxx = pts.reduce((a, p) => a + (p.g - mg) ** 2, 0)
  if (n < 10 || rows.length < 3) return { rows, sets: n, slope: null, margin: 0, verdict: 'few' }
  const slope = pts.reduce((a, p) => a + (p.g - mg) * (p.y - my), 0) / sxx, rest = pts.reduce((a, p) => a + (p.y - my - slope * (p.g - mg)) ** 2, 0)
  // Student t for 95 %, close enough from 8 degrees of freedom on.
  const margin = (1.96 + 2.6 / (n - 2)) * Math.sqrt(rest / (n - 2) / sxx)
  return { rows, sets: n, slope, margin, verdict: Math.abs(slope) <= margin ? 'none' : slope > 0 ? 'right' : 'left' }
}
