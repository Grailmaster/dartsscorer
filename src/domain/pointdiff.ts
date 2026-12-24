import { allFixtures } from './competition'
import { replay } from './match'
import type { Competition, MatchDoc, Stage } from './types'

const cache = new WeakMap<MatchDoc, [number, number]>()
/** Points scored by each side over all legs. Busts score nothing. */
export function scored(m: MatchDoc): [number, number] {
  let n = cache.get(m)
  if (!n) { n = [0, 0]; for (const l of replay(m.rules, m.starter, m.darts).legs) for (const v of l.visits) if (v.outcome !== 'bust') n[v.side] += v.scored; cache.set(m, n) }
  return n
}
/**
 * Adds the points to results saved without them, so that running tournaments can rank by point difference.
 * Closed leagues and finished tournaments keep the ranking they ended with.
 */
export function fillPoints(comps: Competition[], matches: MatchDoc[]): Competition[] {
  let byId: Map<string, MatchDoc> | undefined, any = false
  const out = comps.map(c => {
    if (c.status !== 'active' || c.closed || !allFixtures(c).some(f => f.matchId && f.outcome?.kind === 'played' && !f.outcome.points)) return c
    byId ??= new Map(matches.map(m => [m.id, m]))
    const n = structuredClone(c); let hit = false
    for (const f of allFixtures(n)) { const m = f.matchId && f.outcome?.kind === 'played' && !f.outcome.points ? byId.get(f.matchId) : undefined; if (m) { f.outcome!.points = [...scored(m)]; hit = true } }
    if (hit) any = true
    return hit ? n : c
  })
  return any ? out : comps
}
/** Point difference of every entry in a table, from the same matches that the table counts. */
export function pointDiffs(c: Competition, stage: Stage, matches: MatchDoc[]): Map<string, number> {
  const out = new Map(c.entries.map(e => [e.id, 0])), gone = new Set(stage.type === 'swiss' ? [] : c.entries.filter(e => e.state === 'withdrawn').map(e => e.id)), byId = new Map(matches.filter(m => m.compId === c.id).map(m => [m.id, m]))
  for (const f of stage.fixtures) {
    const m = f.matchId && f.outcome?.kind === 'played' && !f.cancelled ? byId.get(f.matchId) : undefined
    if (!m || !f.a || !f.b || gone.has(f.a) || gone.has(f.b)) continue
    const [x, y] = scored(m), gap = (x - y) * (m.sides[0].playerId === f.a ? 1 : -1)
    out.set(f.a, (out.get(f.a) ?? 0) + gap); out.set(f.b, (out.get(f.b) ?? 0) - gap)
  }
  return out
}
