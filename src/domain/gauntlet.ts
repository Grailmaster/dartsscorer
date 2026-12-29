import { eloTable, expected, ELO_WIDTH, topSamples } from './rating'
import type { Competition, MatchDoc, Player } from './types'

/** The set under test plays one table of matches; its opponents never meet each other. */
export const testedOf = (c: Competition): string | undefined => c.mode === 'gauntlet' ? c.config.tested : undefined

export interface GauntletResult { fixtureId: string; opponent: string; matchId?: string; /** 1 for a win of the tested set, 0.5 for a draw. */ score?: 1 | 0.5 | 0; legs?: [own: number, opponent: number]; points?: number }
/** Every match from the view of the tested set. */
export function gauntletResults(c: Competition): GauntletResult[] {
  const id = testedOf(c)
  return c.stages[0].fixtures.filter(f => !f.cancelled && f.a && f.b).sort((x, y) => x.round - y.round).map(f => {
    const s = f.a === id ? 0 : 1, t = s ? 0 : 1, o = f.outcome
    return { fixtureId: f.id, opponent: (s ? f.a : f.b)!, matchId: f.matchId, ...(o ? { score: o.winner === 'draw' ? 0.5 : o.winner === s ? 1 : 0, legs: [o.legs[s], o.legs[t]], points: o.points ? o.points[s] - o.points[t] : undefined } : {}) }
  })
}

/**
 * Spread of Elo among all sets, the Elo that one point per visit is worth, the spread of single visits, and how far
 * scoring can be off as a guide to winning. A typical set lies 3 points per visit from the average, or 290 Elo.
 */
const SETS_SD = 290, PER_POINT = SETS_SD / 3, VISIT_SD = 26, SCORING_SD = 150
/** Points and visits while scoring, before a finish is possible. */
export interface Scoring { own: { points: number; visits: number }; rivals: { points: number; visits: number }; /** Mean Elo of the opponents, weighted by their visits. */ elo: number }
export interface Estimate { value: number; /** 95 % range to each side. */ margin: number }
/**
 * Best guess of a set's Elo after few matches. It combines three things, each with the weight it deserves: the start value,
 * the scoring compared with the opponents in the same matches, which leaves out the thrower's form, and every win and loss.
 */
export function estimateElo(start: number, results: { rival: number; score: number }[], s?: Scoring): Estimate {
  let weight = 1 / SETS_SD ** 2, mean = start
  if (s && s.own.visits && s.rivals.visits) {
    const gap = s.own.points / s.own.visits - s.rivals.points / s.rivals.visits, sd = Math.hypot(PER_POINT * VISIT_SD * Math.sqrt(1 / s.own.visits + 1 / s.rivals.visits), SCORING_SD)
    mean = (mean * weight + (s.elo + PER_POINT * gap) / sd ** 2) / (weight + 1 / sd ** 2); weight += 1 / sd ** 2
  }
  const b = Math.LN10 / ELO_WIDTH
  let x = mean, info = weight
  for (let i = 0; i < 30; i++) {
    let slope = (mean - x) * weight; info = weight
    for (const r of results) { const e = expected(x, r.rival); slope += b * (r.score - e); info += b * b * e * (1 - e) }
    x += slope / info
  }
  return { value: x, margin: 1.96 / Math.sqrt(info) }
}

/** Estimate from all finished matches of a gauntlet, with the opponents' present ratings. */
export function gauntletEstimate(c: Competition, matches: MatchDoc[], rating: Map<string, number>): Estimate {
  const id = testedOf(c)!, byId = new Map(matches.filter(m => m.compId === c.id).map(m => [m.id, m])), s: Scoring = { own: { points: 0, visits: 0 }, rivals: { points: 0, visits: 0 }, elo: 0 }, results: { rival: number; score: number }[] = []
  let sum = 0
  for (const r of gauntletResults(c)) {
    const m = r.matchId ? byId.get(r.matchId) : undefined, rival = rating.get(r.opponent)
    if (!m || r.score === undefined || rival === undefined) continue
    results.push({ rival, score: r.score })
    topSamples(m).forEach((list, i) => { const own = m.sides[i].playerId === id; for (const x of list) { const t = own ? s.own : s.rivals; t.points += x.points; t.visits += x.visits; if (!own) sum += x.visits * rival } })
  }
  s.elo = s.rivals.visits ? sum / s.rivals.visits : 0
  return estimateElo(c.entries.find(e => e.id === id)!.elo, results, s)
}

/** The start value with which the replayed Elo of a set ends at `target`. Its opponents' ratings follow. */
export function startFor(players: Player[], matches: MatchDoc[], id: string, target: number): number {
  const end = (start: number) => eloTable(players.map(p => p.id === id ? { ...p, startElo: start } : p), matches).rating.get(id)!
  let low = target - 3000, high = target + 3000
  for (let i = 0; i < 24; i++) { const mid = (low + high) / 2; if (end(mid) < target) low = mid; else high = mid }
  return (low + high) / 2
}
