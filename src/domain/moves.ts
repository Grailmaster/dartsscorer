import type { MatchDoc, Player } from './types'

/** Ranks gained (positive) or lost, or 'new' for a set without a rank at the earlier time. */
export type Move = number | 'new'
/** Rank of every id, where a higher value ranks better and equal values share a rank. */
export const ranks = (values: [string, number][]) => new Map(values.map(([id, v]) => [id, 1 + values.filter(([, w]) => w > v).length]))
/** Compares two rankings of the same sets. A higher value ranks better, and sets without a value now are left out. */
export function moves(ids: string[], now: (id: string) => number | null | undefined, before: (id: string) => number | null | undefined): Map<string, Move> {
  const list = (f: typeof now) => ids.flatMap((id): [string, number][] => { const v = f(id); return v == null ? [] : [[id, v]] })
  const a = ranks(list(now)), b = ranks(list(before))
  return new Map([...a].map(([id, r]) => [id, b.has(id) ? b.get(id)! - r : 'new']))
}
/**
 * Sets and matches as they were at an earlier time. If the app had no match by then, this is the start:
 * the sets that were there for the first match, before it was played. Without any match there is nothing to compare.
 */
export function past(players: Player[], matches: MatchDoc[], at: number): { players: Player[]; matches: MatchDoc[]; at: number; start: boolean } | null {
  if (!matches.length) return null
  const first = Math.min(...matches.map(m => m.finishedAt!)), start = at < first, t = start ? first : at
  return { players: players.filter(p => p.createdAt <= t), matches: start ? [] : matches.filter(m => m.finishedAt! <= t), at: t, start }
}
