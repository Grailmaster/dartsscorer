import { isStandard, poolOf, replay, type Rules } from './match'
import type { MatchDoc, Player } from './types'
import { dayOf, quantile } from './util'

export const K = 24
export const expected = (ra: number, rb: number) => 1 / (1 + 10 ** ((rb - ra) / 400))
export function eloStep(ra: number, rb: number, score: 1 | 0.5 | 0): [number, number] {
  const d = K * (score - expected(ra, rb))
  return [ra + d, rb - d]
}
/** Rank-based first rating: best 1650, middle 1500, last 1350. Ties share the mean rank. */
export function eloFromRanks(values: number[], higherIsBetter = true): number[] {
  const n = values.length
  if (n < 2) return values.map(() => 1500)
  return values.map(v => {
    const better = values.filter(w => (higherIsBetter ? w > v : w < v)).length
    const same = values.filter(w => w === v).length
    return 1500 + 150 * (1 - (2 * (better + (same - 1) / 2)) / (n - 1))
  })
}

export interface EloPoint { matchId: string; seq: number; t: number; before: number; after: number; delta: number; expected: number; opponent: string; compId?: string }
export interface EloTable { rating: Map<string, number>; history: Map<string, EloPoint[]> }
export const confirmed = (m: MatchDoc) => m.status === 'final' && !m.corrects
export const inOrder = (ms: MatchDoc[]) => ms.filter(confirmed).sort((a, b) => a.finalSeq! - b.finalSeq!)

/** Replays every rated match in its original order. Corrections therefore flow into all later ratings. */
export function eloTable(players: Player[], matches: MatchDoc[], pool = poolOf({ start: 501, in: 'straight', out: 'double' } as Rules)): EloTable {
  const rating = new Map(players.map(p => [p.id, p.startElo])), history = new Map<string, EloPoint[]>()
  for (const m of inOrder(matches)) {
    if (!m.rated || poolOf(m.rules) !== pool) continue
    const w = replay(m.rules, m.starter, m.darts).winner
    if (w === undefined) continue
    const [a, b] = m.sides.map(s => s.playerId)
    const ra = rating.get(a) ?? 1500, rb = rating.get(b) ?? 1500
    const [na, nb] = eloStep(ra, rb, w === 'draw' ? 0.5 : w === 0 ? 1 : 0)
    const add = (id: string, before: number, after: number, e: number, opponent: string) => {
      rating.set(id, after)
      const h = history.get(id) ?? []
      h.push({ matchId: m.id, seq: m.finalSeq!, t: m.finishedAt!, before, after, delta: after - before, expected: e, opponent, compId: m.compId })
      history.set(id, h)
    }
    add(a, ra, na, expected(ra, rb), b); add(b, rb, nb, expected(rb, ra), a)
  }
  return { rating, history }
}

export interface TopSample { x: number; day: string; matchId: string }
const topCache = new WeakMap<MatchDoc, [TopSample[], TopSample[]]>()
/** Mean of the first three visits for each leg and side. */
export function topSamples(m: MatchDoc): [TopSample[], TopSample[]] {
  const c = topCache.get(m); if (c) return c
  const out: [TopSample[], TopSample[]] = [[], []]
  if (m.rated && isStandard(m.rules)) for (const leg of replay(m.rules, m.starter, m.darts).legs) {
    if (leg.winner === undefined) continue
    for (const s of [0, 1] as const) {
      const v = leg.visits.filter(v => v.side === s).slice(0, 3)
      if (v.length < 3 || v.some(x => x.darts.length < 3 && x.outcome !== 'bust')) continue
      const d = leg.visits[0].darts[0]
      out[s].push({ x: (v[0].scored + v[1].scored + v[2].scored) / 3, day: dayOf(d.t, d.o), matchId: m.id })
    }
  }
  topCache.set(m, out)
  return out
}
export interface Top { n: number; days: number; value: number | null; status: 'collecting' | 'provisional' | 'ranked' }
export function top(samples: TopSample[]): Top {
  const n = samples.length, days = new Set(samples.map(s => s.day)).size
  if (n < 10) return { n, days, value: null, status: 'collecting' }
  return { n, days, value: quantile(samples.map(s => s.x).sort((a, b) => a - b), 0.8), status: n >= 30 && days >= 5 ? 'ranked' : 'provisional' }
}
export function allTop(s: TopSample[]): { all: Top; current: Top; peak: number | null } {
  let peak: number | null = null
  for (let i = 50; i <= s.length; i++) { const t = top(s.slice(i - 50, i)); if (t.status === 'ranked' && (peak === null || t.value! > peak)) peak = t.value }
  return { all: top(s), current: top(s.slice(-50)), peak }
}
