import { poolOf, replay, type Rules } from './match'
import type { MatchDoc, Player } from './types'
import { dayOf } from './util'

/**
 * Chess-like numbers: the spec's scale (400 points, K 24, start 1350 to 1650) stretched by 10/3 around the middle.
 * Every win chance is the same as before; a gap of 1000 points means about 85 %.
 */
export const ELO_MIDDLE = 2300, ELO_SPREAD = 500, ELO_WIDTH = 4000 / 3, K = 80
/** From the first scale (middle 1500) to the present one. */
export const widerElo = (old: number) => ELO_MIDDLE + ((old - 1500) * 10) / 3
export const expected = (ra: number, rb: number) => 1 / (1 + 10 ** ((rb - ra) / ELO_WIDTH))
export function eloStep(ra: number, rb: number, score: 1 | 0.5 | 0): [number, number] {
  const d = K * (score - expected(ra, rb))
  return [ra + d, rb - d]
}
/** Rank-based first rating: best 2800, middle 2300, last 1800. Ties share the mean rank. */
export function eloFromRanks(values: number[], higherIsBetter = true): number[] {
  const n = values.length
  if (n < 2) return values.map(() => ELO_MIDDLE)
  return values.map(v => {
    const better = values.filter(w => (higherIsBetter ? w > v : w < v)).length
    const same = values.filter(w => w === v).length
    return ELO_MIDDLE + ELO_SPREAD * (1 - (2 * (better + (same - 1) / 2)) / (n - 1))
  })
}

export interface EloPoint { matchId: string; seq: number; t: number; before: number; after: number; delta: number; expected: number; opponent: string; compId?: string }
export interface EloTable { rating: Map<string, number>; history: Map<string, EloPoint[]> }
export const confirmed = (m: MatchDoc) => m.status === 'final' && !m.corrects
export const inOrder = (ms: MatchDoc[]) => ms.filter(confirmed).sort((a, b) => a.finalSeq! - b.finalSeq! || a.finishedAt! - b.finishedAt! || (a.id < b.id ? -1 : 1))

/** Replays every rated match in its original order. Corrections therefore flow into all later ratings. */
export function eloTable(players: Player[], matches: MatchDoc[], pool = poolOf({ start: 501, in: 'straight', out: 'double' } as Rules)): EloTable {
  const rating = new Map(players.map(p => [p.id, p.startElo])), history = new Map<string, EloPoint[]>()
  for (const m of inOrder(matches)) {
    if (!m.rated || poolOf(m.rules) !== pool) continue
    const st = replay(m.rules, m.starter, m.darts)
    // One dart each at the bull says little about strength, so such a match stays a draw for Elo.
    const w = st.over && st.legsWon[0] === st.legsWon[1] && m.rules.fixedLegs ? 'draw' : st.winner
    if (w === undefined) continue
    const [a, b] = m.sides.map(s => s.playerId)
    const ra = rating.get(a) ?? ELO_MIDDLE, rb = rating.get(b) ?? ELO_MIDDLE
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

/**
 * First 9 average with a mild weight for the 20/19 rate. Darts in 1 and 5 stay out: they show drift to one side,
 * and darts at double 1 inflate the 1s.
 * Few darts say little, so such a set is pulled towards the average: 600 darts count half.
 */
export function strength(rows: { first9?: number; hit2019?: number; darts?: number }[]): (number | undefined)[] {
  const z = (k: 'first9' | 'hit2019') => {
    const v = rows.map(r => r[k]).filter(x => x !== undefined && x > 0) as number[], mean = v.reduce((a, b) => a + b, 0) / v.length
    const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length) || 1
    return (x?: number) => x !== undefined && x > 0 ? (x - mean) / sd : 0
  }
  const f = z('first9'), h = z('hit2019')
  return rows.map(r => r.first9 !== undefined && r.first9 > 0 ? (0.8 * f(r.first9) + 0.2 * h(r.hit2019)) * (r.darts === undefined ? 1 : r.darts / (r.darts + 600)) : undefined)
}

export interface TopSample { points: number; visits: number; squares: number; day: string; matchId: string; t: number }
export const SCORING_ABOVE = 170
const topCache = new WeakMap<MatchDoc, [TopSample[], TopSample[]]>()
/** Scoring visits of each finished leg and side: every visit that starts above 170, so before a finish is possible. */
export function topSamples(m: MatchDoc): [TopSample[], TopSample[]] {
  const c = topCache.get(m); if (c) return c
  const out: [TopSample[], TopSample[]] = [[], []]
  if (m.rated && m.rules.in === 'straight') for (const leg of replay(m.rules, m.starter, m.darts).legs) {
    if (leg.winner === undefined) continue
    const d = leg.visits[0].darts[0], day = dayOf(d.t, d.o)
    for (const s of [0, 1] as const) {
      const v = leg.visits.filter(v => v.side === s && v.before > SCORING_ABOVE && (v.darts.length === 3 || v.outcome === 'bust'))
      if (v.length) out[s].push({ points: v.reduce((n, x) => n + x.scored, 0), squares: v.reduce((n, x) => n + x.scored ** 2, 0), visits: v.length, day, matchId: m.id, t: m.finishedAt! })
    }
  }
  topCache.set(m, out)
  return out
}

/** Darts a set needs before its TOP counts as settled. */
export const TOP_SETTLED = 1000
const TOP_FIRST = 200, VISIT_SD = 26, PRIOR = 110, PRIOR_LEGACY = 195, FORM_DAY = 150, FORM_PERIOD = 20, PERIOD_VISITS = 600
export interface Top { value: number | null; margin: number; darts: number; legs: number; status: 'collecting' | 'imported' | 'provisional' | 'settled' }
export interface TopTable { now: Map<string, Top>; history: (id: string) => { matchId: string; t: number; top: Top }[] }

/** Expected distance from the average set, in points per visit, from figures of an earlier spreadsheet. */
function legacyOffsets(players: Player[]): { mean: number | null; offset: Map<string, number> } {
  const rows = players.filter(p => p.legacy?.first9), offset = new Map<string, number>()
  if (rows.length < 2) return { mean: rows[0]?.legacy!.first9 ?? null, offset: new Map(rows.map(p => [p.id, 0])) }
  const score = strength(rows.map(p => p.legacy!))
  rows.forEach((p, i) => offset.set(p.id, 3 * score[i]!))
  return { mean: rows.reduce((n, p) => n + p.legacy!.first9!, 0) / rows.length, offset }
}
/**
 * TOP: points per visit while scoring, over the last `window` darts of a set, corrected for the thrower's form.
 * Form has two parts, a slow one (periods of about 600 visits) and one per day. Both come from all sets thrown then,
 * so a bad day or an earlier, weaker year does not count against the sets used at that time.
 * Each set starts at its spreadsheet level, or at the average, and moves away from it as darts come in.
 */
export function topTable(players: Player[], matches: MatchDoc[], window = 2000, useLegacy = true): TopTable {
  const samples = new Map<string, TopSample[]>()
  for (const m of inOrder(matches)) topSamples(m).forEach((s, i) => {
    const id = m.sides[i].playerId, list = samples.get(id)
    if (list) list.push(...s); else samples.set(id, [...s])
  })
  const legacy = useLegacy ? legacyOffsets(players) : { mean: null, offset: new Map<string, number>() }
  const offset = (id: string) => legacy.offset.get(id) ?? 0, prior = (id: string) => legacy.offset.has(id) ? PRIOR_LEGACY : PRIOR

  // Totals per set and day
  const cells = new Map<string, { id: string; day: string; points: number; visits: number }>(), dayVisits = new Map<string, number>()
  let points = 0, visits = 0, squares = 0
  for (const [id, list] of samples) for (const s of list) {
    const k = s.day + id, c = cells.get(k)
    if (c) { c.points += s.points; c.visits += s.visits } else cells.set(k, { id, day: s.day, points: s.points, visits: s.visits })
    dayVisits.set(s.day, (dayVisits.get(s.day) ?? 0) + s.visits); points += s.points; visits += s.visits; squares += s.squares
  }
  const periodOf = new Map<string, number>(); let period = 0, filled = 0
  for (const day of [...dayVisits.keys()].sort()) { if (filled >= PERIOD_VISITS) { period++; filled = 0 } periodOf.set(day, period); filled += dayVisits.get(day)! }

  const mean = visits ? points / visits : legacy.mean ?? 0, level = new Map([...samples.keys()].map(id => [id, mean + offset(id)]))
  const slow = new Array<number>(period + 1).fill(0), daily = new Map<string, number>(), form = (day: string) => slow[periodOf.get(day)!] + (daily.get(day) ?? 0)
  let centre = mean
  for (let i = 0; i < 40 && visits; i++) {
    const p = slow.map(() => [0, FORM_PERIOD]), q = new Map<string, [number, number]>(), l = new Map<string, [number, number]>()
    for (const c of cells.values()) { const k = p[periodOf.get(c.day)!]; k[0] += c.points - c.visits * (level.get(c.id)! + (daily.get(c.day) ?? 0)); k[1] += c.visits }
    p.forEach(([a, b], j) => { slow[j] = a / b })
    for (const c of cells.values()) { const k = q.get(c.day) ?? [0, FORM_DAY]; k[0] += c.points - c.visits * (level.get(c.id)! + slow[periodOf.get(c.day)!]); k[1] += c.visits; q.set(c.day, k) }
    for (const [day, [a, b]] of q) daily.set(day, a / b)
    // Form is zero on average, so TOP stays on the scale of the real scores.
    let sum = 0; for (const [day, n] of dayVisits) sum += n * form(day)
    for (let j = 0; j < slow.length; j++) slow[j] -= sum / visits
    for (const c of cells.values()) { const k = l.get(c.id) ?? [0, 0]; k[0] += c.points - c.visits * form(c.day); k[1] += c.visits; l.set(c.id, k) }
    let a = 0, b = 0; for (const [id, [x, n]] of l) { const w = n * prior(id) / (n + prior(id)); a += w * (x / n - offset(id)); b += w }
    centre = a / b
    for (const [id, [x, n]] of l) level.set(id, (x + prior(id) * (centre + offset(id))) / (n + prior(id)))
  }
  if (!visits) centre = legacy.mean ?? 0
  const sd = visits >= 300 ? Math.sqrt(Math.max(1, squares / visits - mean ** 2)) : VISIT_SD

  const rate = (id: string, list: TopSample[], end = list.length): Top => {
    let x = 0, n = 0, i = end
    while (i > 0 && 3 * n < window) { const s = list[--i]; x += s.points - s.visits * form(s.day); n += s.visits }
    const w = prior(id), darts = 3 * n, imported = legacy.offset.has(id)
    const status = darts >= Math.min(TOP_SETTLED, window) ? 'settled' : darts === 0 && imported ? 'imported' : imported || darts >= TOP_FIRST ? 'provisional' : 'collecting'
    return { value: status === 'collecting' ? null : (x + w * (centre + offset(id))) / (n + w), margin: 1.96 * sd / Math.sqrt(n + w), darts, legs: end - i, status }
  }
  const now = new Map<string, Top>()
  for (const p of players) { const t = rate(p.id, samples.get(p.id) ?? []); if (t.darts || t.value !== null) now.set(p.id, t) }
  return {
    now,
    history: id => { const list = samples.get(id) ?? []; return list.flatMap((s, i) => list[i + 1]?.matchId === s.matchId ? [] : [{ matchId: s.matchId, t: s.t, top: rate(id, list, i + 1) }]) },
  }
}
