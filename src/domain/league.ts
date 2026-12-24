import type { Competition, Fixture, Stage } from './types'
import type { Side } from './x01'
import { cmp, rng, shuffle, uid } from './util'

type Pair = [string, string]
/** Circle method. With an odd number one player has a bye in each round. */
export function circle(ids: string[]): Pair[][] {
  const list: (string | null)[] = ids.length % 2 ? [...ids, null] : [...ids]
  const n = list.length, rounds: Pair[][] = []
  for (let r = 0; r < n - 1; r++) {
    const pairs: Pair[] = []
    for (let i = 0; i < n / 2; i++) { const a = list[i], b = list[n - 1 - i]; if (a !== null && b !== null) pairs.push([a, b]) }
    rounds.push(pairs)
    list.splice(1, 0, list.pop()!)
  }
  return rounds
}
/** Chooses who starts each match so that starts and non-starts differ by at most one per player (Euler circuits). */
export function balance(pairs: Pair[]): Side[] {
  const adj = new Map<string, { e: number; to: string }[]>(), HUB = ' hub'
  const edges: Pair[] = [...pairs]
  const deg = new Map<string, number>()
  for (const [a, b] of pairs) { deg.set(a, (deg.get(a) ?? 0) + 1); deg.set(b, (deg.get(b) ?? 0) + 1) }
  for (const [v, d] of deg) if (d % 2) edges.push([v, HUB])
  edges.forEach(([a, b], e) => { for (const [x, y] of [[a, b], [b, a]]) { if (!adj.has(x)) adj.set(x, []); adj.get(x)!.push({ e, to: y }) } })
  const used = new Set<number>(), start: Side[] = pairs.map(() => 0)
  for (const v0 of adj.keys()) {
    let v = v0
    for (;;) {
      const list = adj.get(v)!
      while (list.length && used.has(list[list.length - 1].e)) list.pop()
      const next = list.pop()
      if (!next) break
      used.add(next.e)
      if (next.e < pairs.length) start[next.e] = pairs[next.e][0] === v ? 0 : 1
      v = next.to
    }
  }
  return start
}
/** Fixtures for a table. `rounds` may exceed one full cycle; repeated pairings swap the starter. */
export function tableFixtures(ids: string[], schedule: 'single' | 'double' | 'games', games: number | undefined, seed: number): Fixture[] {
  const base = circle(shuffle(ids, rng(seed))), full = base.length
  const total = schedule === 'single' ? full : schedule === 'double' ? 2 * full : Math.min(games ?? full, 2 * full)
  const repeated = Math.max(0, total - full), first = Math.min(total, full)
  const out: Fixture[] = []
  const starters = new Map<Pair, Side>()
  // A repeated pairing cancels itself out, so only pairings played once need balancing.
  for (const part of [base.slice(0, repeated), base.slice(repeated, first)]) { const flat = part.flat(); balance(flat).forEach((s, i) => starters.set(flat[i], s)) }
  for (let r = 0; r < total; r++) base[r % full].forEach((p, slot) => {
    const s = starters.get(p)!
    out.push({ id: uid(), round: r + 1, slot, a: p[0], b: p[1], starter: r < full ? s : s === 0 ? 1 : 0 })
  })
  return out
}

/** Whether every played result carries its points. Only then can the point difference decide a rank. */
export const hasPoints = (fixtures: Fixture[]) => fixtures.every(f => f.outcome?.kind !== 'played' || !!f.outcome.points)
export interface Row { id: string; pos: number; p: number; w: number; d: number; l: number; sf: number; sa: number; lf: number; la: number; diff: number; pts: number; form: ('W' | 'D' | 'L')[]; why: string; withdrawn: boolean; left: number }
export function standings(comp: Competition, stage: Stage): Row[] {
  const ids = comp.entries.filter(e => stage.division === undefined || e.division === stage.division)
  const gone = new Set(ids.filter(e => e.state === 'withdrawn').map(e => e.id))
  const rows = new Map<string, Row>(ids.map(e => [e.id, { id: e.id, pos: 0, p: 0, w: 0, d: 0, l: 0, sf: 0, sa: 0, lf: 0, la: 0, diff: 0, pts: 0, form: [], why: '', withdrawn: gone.has(e.id), left: 0 }]))
  const live = stage.fixtures.filter(f => !f.cancelled && f.a && f.b && !gone.has(f.a) && !gone.has(f.b))
  const done = live.filter(f => f.outcome)
  for (const f of live) if (!f.outcome) { rows.get(f.a!)!.left++; rows.get(f.b!)!.left++ }
  const score = (f: Fixture, s: Side) => f.outcome!.winner === 'draw' ? 1 : f.outcome!.winner === s ? 3 : 0
  for (const f of done) for (const s of [0, 1] as const) {
    const r = rows.get(s ? f.b! : f.a!)!, o = f.outcome!, x = score(f, s), t = s ? 0 : 1
    r.p++; r.pts += x; r.lf += o.legs[s]; r.la += o.legs[t]; r.sf += o.sets[s]; r.sa += o.sets[t]; r.diff += o.points ? o.points[s] - o.points[t] : 0
    r[x === 3 ? 'w' : x === 1 ? 'd' : 'l']++; r.form.push(x === 3 ? 'W' : x === 1 ? 'D' : 'L')
  }
  const sets = comp.config.rules.setsToWin > 1 && !comp.config.rules.fixedLegs
  const keys: [string, (r: Row) => number][] = [
    ['points', r => r.pts], ...(sets ? [['set difference', (r: Row) => r.sf - r.sa] as [string, (r: Row) => number]] : []),
    ['leg difference', r => r.lf - r.la], ['legs won', r => r.lf], ...(hasPoints(done) ? [['point difference', (r: Row) => r.diff] as [string, (r: Row) => number]] : []),
  ]
  const seed = new Map(ids.map(e => [e.id, e.seed]))
  const main = (a: Row, b: Row) => { for (const [, k] of keys) { const d = k(b) - k(a); if (d) return d } return 0 }
  const list = [...rows.values()].filter(r => !r.withdrawn).sort((a, b) => main(a, b))
  const result: Row[] = []
  for (let i = 0; i < list.length;) {
    let j = i + 1
    while (j < list.length && main(list[i], list[j]) === 0) j++
    const tie = list.slice(i, j)
    const h2h = new Map<string, number>(tie.map(r => [r.id, 0]))
    let use = tie.length > 1
    if (use) {
      const count = new Map<string, number>()
      for (const f of done) if (h2h.has(f.a!) && h2h.has(f.b!)) {
        const k = [f.a, f.b].sort().join(); count.set(k, (count.get(k) ?? 0) + 1)
        h2h.set(f.a!, h2h.get(f.a!)! + score(f, 0)); h2h.set(f.b!, h2h.get(f.b!)! + score(f, 1))
      }
      use = count.size === (tie.length * (tie.length - 1)) / 2 && new Set(count.values()).size === 1
    }
    tie.sort((a, b) => (use ? h2h.get(b.id)! - h2h.get(a.id)! : 0) || seed.get(a.id)! - seed.get(b.id)! || cmp(a.id, b.id))
    tie.forEach((r, n) => {
      if (n) r.why = use && h2h.get(r.id) !== h2h.get(tie[n - 1].id) ? 'head-to-head points' : 'starting seed'
      else if (result.length) { const prev = result[result.length - 1]; r.why = keys.find(([, k]) => k(prev) !== k(r))![0] }
      result.push(r)
    })
    i = j
  }
  result.push(...[...rows.values()].filter(r => r.withdrawn).sort((a, b) => seed.get(a.id)! - seed.get(b.id)!).map(r => ({ ...r, why: 'withdrawal' })))
  result.forEach((r, i) => { r.pos = i + 1 })
  return result
}
/** Meaning of a table position in a league pyramid. */
export function zone(pos: number, n: number, division: number, divisions: number): 'champion' | 'up' | 'playoffUp' | 'playoffDown' | 'down' | '' {
  if (division === 0 && pos === 1) return 'champion'
  if (division > 0 && pos <= 2) return 'up'
  if (division > 0 && pos === 3) return 'playoffUp'
  if (division < divisions - 1) { if (pos >= n - 1) return 'down'; if (pos === n - 2) return 'playoffDown' }
  return ''
}
