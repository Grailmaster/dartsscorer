import { useMemo } from 'react'
import { useStore } from '../data/store'
import { eloTable, inOrder, topTable, type EloTable, type Top, type TopTable } from '../domain/rating'
import { collect, withOld, type Agg } from '../domain/stats'
import { driftTable, type Drift } from '../domain/drift'
import type { MatchDoc, Player } from '../domain/types'

export interface Derived { elo: EloTable; stats: Map<string, Agg>; /** Statistics that start from the spreadsheet figures. */ all: Map<string, Agg>; top: TopTable; drift: Map<string, Drift>; byId: Map<string, Player>; order: MatchDoc[] }
let last: { p: Player[]; m: MatchDoc[]; w: number; d: Derived } | null = null
/** Ratings and statistics for the whole data set. Recomputed only when confirmed data changed. */
export function derive(players: Player[], matches: MatchDoc[], window: number): Derived {
  if (last && last.p === players && last.w === window) {
    if (last.m === matches) return last.d
    const o = inOrder(matches)
    if (o.length === last.d.order.length && o.every((m, i) => m === last!.d.order[i])) { last = { ...last, m: matches }; return last.d }
  }
  const order = inOrder(matches), stats = collect(matches)
  const d: Derived = { order, elo: eloTable(players, matches), stats, all: withOld(stats, players), top: topTable(players, matches, window), drift: driftTable(players, matches, window), byId: new Map(players.map(p => [p.id, p])) }
  last = { p: players, m: matches, w: window, d }
  return d
}
export function useDerived(): Derived { const p = useStore(s => s.players), m = useStore(s => s.matches), w = useStore(s => s.settings.topWindow); return useMemo(() => derive(p, m, w), [p, m, w]) }
/** Short note on how far a TOP value can be trusted. */
export function topNote(t?: Top): string {
  if (!t || t.status === 'collecting') return `Collecting data · ${t?.darts ?? 0}/200 darts`
  const margin = `±${t.margin.toFixed(1)}`
  return t.status === 'imported' ? `From your list · ${margin}` : `${margin} · ${t.darts.toLocaleString('en-GB')} darts${t.status === 'provisional' ? ' · provisional' : ''}`
}
/** Short drift label for lists. Empty while nothing is clear. */
export const driftLabel = (x?: Drift) => !x?.side || x.side === 'centre' ? '' : `${x.source === 'list' ? 'May drift' : 'Drifts'} ${x.side}`
