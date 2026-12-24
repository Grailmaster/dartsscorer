import { replay } from './match'
import type { Competition, MatchDoc, Stage } from './types'

const cache = new WeakMap<MatchDoc, number>()
/** Points scored by the first side minus points scored by the second, over all legs. Busts score nothing. */
export function scoreGap(m: MatchDoc): number {
  let n = cache.get(m)
  if (n === undefined) { n = replay(m.rules, m.starter, m.darts).legs.reduce((a, l) => l.visits.reduce((b, v) => b + (v.outcome === 'bust' ? 0 : v.side ? -v.scored : v.scored), a), 0); cache.set(m, n) }
  return n
}
/** Point difference of every entry in a table, from the same matches that the table counts. */
export function pointDiffs(c: Competition, stage: Stage, matches: MatchDoc[]): Map<string, number> {
  const out = new Map(c.entries.map(e => [e.id, 0])), gone = new Set(stage.type === 'swiss' ? [] : c.entries.filter(e => e.state === 'withdrawn').map(e => e.id)), byId = new Map(matches.filter(m => m.compId === c.id).map(m => [m.id, m]))
  for (const f of stage.fixtures) {
    const m = f.matchId && f.outcome?.kind === 'played' && !f.cancelled ? byId.get(f.matchId) : undefined
    if (!m || !f.a || !f.b || gone.has(f.a) || gone.has(f.b)) continue
    const gap = scoreGap(m) * (m.sides[0].playerId === f.a ? 1 : -1)
    out.set(f.a, (out.get(f.a) ?? 0) + gap); out.set(f.b, (out.get(f.b) ?? 0) - gap)
  }
  return out
}
