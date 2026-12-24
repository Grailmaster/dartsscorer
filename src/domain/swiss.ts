import type { Competition, Fixture, Stage, SwissDraw } from './types'
import type { Side } from './x01'
import { hasPoints, type Row } from './league'
import { cheapestPairs } from './matching'
import { cmp, rng } from './util'

/** Rounds after which one set can be clearly ahead. */
export const swissRounds = (n: number) => Math.max(1, Math.ceil(Math.log2(Math.max(2, n))))
export const swissStage = (c: Competition) => c.stages.find(s => s.type === 'swiss')
export const lastRound = (s: Stage) => s.fixtures.reduce((n, f) => Math.max(n, f.round), 0)
/** Points in halves: a win, a bye or a walkover gives 2, a draw 1. */
const halves = (f: Fixture, s: Side) => f.outcome!.winner === 'draw' ? 1 : f.outcome!.winner === s ? 2 : 0

export interface SwissRow extends Row { buchholz: number; byes: number }
/** Order by points, Buchholz, leg difference, legs won and seed. Withdrawn sets keep their results but stand last. */
export function swissTable(c: Competition, stage: Stage): SwissRow[] {
  const seed = new Map(c.entries.map(e => [e.id, e.seed]))
  const rows = new Map(c.entries.map((e): [string, SwissRow] => [e.id, { id: e.id, pos: 0, p: 0, w: 0, d: 0, l: 0, sf: 0, sa: 0, lf: 0, la: 0, diff: 0, pts: 0, form: [], why: '', withdrawn: e.state === 'withdrawn', left: 0, buchholz: 0, byes: 0 }]))
  const fixtures = [...stage.fixtures].sort((a, b) => a.round - b.round)
  for (const f of fixtures) for (const s of [0, 1] as const) {
    const r = rows.get((s ? f.b : f.a) ?? '')
    if (!r || f.cancelled) continue
    if (!f.outcome) { r.left++; continue }
    const x = halves(f, s), o = f.outcome, t = s ? 0 : 1
    r.pts += x / 2
    if (o.kind === 'bye') r.byes++
    if (o.kind !== 'played') continue
    r.p++; r.lf += o.legs[s]; r.la += o.legs[t]; r.sf += o.sets[s]; r.sa += o.sets[t]; r.diff += o.points ? o.points[s] - o.points[t] : 0
    r[x === 2 ? 'w' : x ? 'd' : 'l']++; r.form.push(x === 2 ? 'W' : x ? 'D' : 'L')
  }
  for (const f of fixtures) if (f.outcome?.kind === 'played') { const a = rows.get(f.a!)!, b = rows.get(f.b!)!; a.buchholz += b.pts; b.buchholz += a.pts }
  const keys: [string, (r: SwissRow) => number][] = [['withdrawal', r => r.withdrawn ? 0 : 1], ['points', r => r.pts], ['Buchholz', r => r.buchholz], ['leg difference', r => r.lf - r.la], ['legs won', r => r.lf], ...(hasPoints(fixtures) ? [['point difference', (r: SwissRow) => r.diff] as [string, (r: SwissRow) => number]] : []), ['starting seed', r => -seed.get(r.id)!]]
  const list = [...rows.values()].sort((a, b) => { for (const [, k] of keys) { const d = k(b) - k(a); if (d) return d } return cmp(a.id, b.id) })
  list.forEach((r, i) => { r.pos = i + 1; if (i) r.why = keys.find(([, k]) => k(list[i - 1]) !== k(r))?.[0] ?? '' })
  return list
}

/** Whether the next round can be drawn: every match is decided, and rounds are left. */
export const canDraw = (c: Competition) => {
  const s = swissStage(c)
  return !!s && c.status === 'active' && lastRound(s) < c.config.rounds! && s.fixtures.every(f => f.outcome || f.cancelled) && c.entries.filter(e => e.state === 'active').length > 1
}
const key = (a: string, b: string) => a < b ? `${a} ${b}` : `${b} ${a}`
/**
 * Pairings for the next round. Round 1: upper half against lower half by seed. Later rounds: as few rematches as possible,
 * then the smallest gaps in points, then an even share of first throws, then the best seeds first.
 * The same results always give the same draw, also on another device.
 */
export function drawRound(c: Competition): { fixtures: Fixture[]; draw: SwissDraw } {
  const stage = swissStage(c)!, round = lastRound(stage) + 1, random = rng(c.seed + round * 7919)
  const table = new Map(swissTable(c, stage).map(r => [r.id, r])), field = c.entries.filter(e => e.state === 'active').sort((a, b) => a.seed - b.seed || cmp(a.id, b.id)).map(e => e.id)
  const met = new Map<string, number>(), throws = new Map<string, number>()
  for (const f of stage.fixtures) if (f.a && f.b && f.outcome?.kind === 'played') {
    met.set(key(f.a, f.b), (met.get(key(f.a, f.b)) ?? 0) + 1)
    for (const [id, n] of [[f.a, f.starter ? -1 : 1], [f.b, f.starter ? 1 : -1]] as const) throws.set(id, (throws.get(id) ?? 0) + n)
  }
  const points = (id: string) => table.get(id)!.pts * 2, balance = (id: string) => throws.get(id) ?? 0, again = (a: string, b: string) => met.get(key(a, b)) ?? 0
  /** Uneven first throws of a pair if side `s` starts. */
  const uneven = (a: string, b: string, s: Side) => Math.abs(balance(a) + (s ? -1 : 1)) + Math.abs(balance(b) + (s ? 1 : -1))
  const level = (a: string, b: string) => Math.min(uneven(a, b, 0), uneven(a, b, 1))
  const pair = (ids: string[]): [string, string][] => {
    const n = ids.length
    if (round === 1) return ids.slice(0, n / 2).map((id, i) => [id, ids[n / 2 + i]])
    const STEP = 1_000_000n, N = BigInt(n), tie = N ** N
    const p = cheapestPairs(n, (i, j) => ((BigInt(again(ids[i], ids[j])) * STEP + BigInt(Math.abs(points(ids[i]) - points(ids[j])))) * STEP + BigInt(level(ids[i], ids[j]))) * tie + BigInt(j) * N ** BigInt(n - 1 - i))
    return p.flatMap((j, i): [string, string][] => i < j ? [[ids[i], ids[j]]] : [])
  }
  let bye: string | undefined, pairs: [string, string][] = []
  if (field.length % 2) {
    const least = (l: string[], f: (id: string) => number) => { const m = Math.min(...l.map(f)); return l.filter(id => f(id) === m) }
    const waiting = least(least(field, id => table.get(id)!.byes), points).reverse()
    let best = Infinity
    for (const id of waiting) {
      const p = pair(field.filter(x => x !== id)), n = p.reduce((s, [a, b]) => s + again(a, b), 0)
      if (n < best) { best = n; bye = id; pairs = p }
      if (!best) break
    }
  } else pairs = pair(field)
  // Fixed ids: if two devices draw the same round, they get the same fixtures.
  const id = (slot: number) => `${stage.id}-r${round}-${slot}`
  const fixtures = pairs.map(([a, b], slot): Fixture => {
    const x = uneven(a, b, 0), y = uneven(a, b, 1), coin: Side = random() < 0.5 ? 0 : 1
    return { id: id(slot), round, slot, a, b, starter: x < y ? 0 : y < x ? 1 : coin }
  })
  if (bye) fixtures.push({ id: id(fixtures.length), round, slot: fixtures.length, a: bye, b: null, starter: 0, outcome: { kind: 'bye', winner: 0, legs: [0, 0], sets: [0, 0] } })
  return {
    fixtures,
    draw: { round, rematches: pairs.filter(([a, b]) => again(a, b)).map(([a, b]) => [a, b]), gap: pairs.reduce((s, [a, b]) => s + Math.abs(points(a) - points(b)), 0) / 2, ...(bye ? { bye } : {}) },
  }
}
