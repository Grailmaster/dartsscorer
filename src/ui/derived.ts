import { useMemo } from 'react'
import { useStore } from '../data/store'
import { allTop, eloTable, inOrder, topSamples, type EloTable, type TopSample } from '../domain/rating'
import { collect, type Agg } from '../domain/stats'
import type { MatchDoc, Player } from '../domain/types'

export interface Derived { elo: EloTable; stats: Map<string, Agg>; samples: Map<string, TopSample[]>; tops: Map<string, ReturnType<typeof allTop>>; byId: Map<string, Player>; order: MatchDoc[] }
let last: { p: Player[]; m: MatchDoc[]; d: Derived } | null = null
/** Ratings and statistics for the whole data set. Recomputed only when confirmed data changed. */
export function derive(players: Player[], matches: MatchDoc[]): Derived {
  if (last && last.p === players) {
    if (last.m === matches) return last.d
    const o = inOrder(matches)
    if (o.length === last.d.order.length && o.every((m, i) => m === last!.d.order[i])) { last = { ...last, m: matches }; return last.d }
  }
  const order = inOrder(matches), samples = new Map<string, TopSample[]>()
  for (const m of order) topSamples(m).forEach((s, i) => { const id = m.sides[i].playerId; if (!samples.has(id)) samples.set(id, []); samples.get(id)!.push(...s) })
  const d: Derived = { order, elo: eloTable(players, matches), stats: collect(matches), samples, tops: new Map([...samples].map(([id, s]) => [id, allTop(s)])), byId: new Map(players.map(p => [p.id, p])) }
  last = { p: players, m: matches, d }
  return d
}
export function useDerived(): Derived { const p = useStore(s => s.players), m = useStore(s => s.matches); return useMemo(() => derive(p, m), [p, m]) }
