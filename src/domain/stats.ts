import { attempts, isStandard, other, replay } from './match'
import { canFinish } from './checkout'
import { isDouble, isTreble, type Field } from './x01'
import type { MatchDoc, Player } from './types'
import { inOrder } from './rating'

export const BINS = ['0', '1–39', '40–59', '60–79', '80–99', '100–119', '120–139', '140–159', '160–179', '180']
const EDGE = [1, 40, 60, 80, 100, 120, 140, 160, 180]
export const OVER = [60, 80, 100, 120, 140, 160, 180]
export interface Agg {
  played: number; won: number; drawn: number; lost: number
  legsW: number; legsL: number; setsW: number; setsL: number
  starts: number; holds: number; oppStarts: number; breaks: number; decW: number; decL: number
  points: number; avgDarts: number; darts: number; visits: number; busts: number
  bins: number[]; over: number[]
  f9: number; f9Darts: number; f12: number; f12Darts: number
  bestVisit: number; bestLeg: number; bestMatch: number; fewest: number; winDarts: number
  highOut: number; outs100: number; outsBy: number[]
  tries: number; hits: number; knownVisits: number; chanceVisits: number; coOpp: number; coWon: number
  aimed: number; aimedHit: number
  fields: Record<Field, number>; scoringFields: Record<Field, number>
  doubles: Record<Field, [number, number]>
  form: ('W' | 'D' | 'L')[]
  /** Spreadsheet figures, kept apart so that they are never added twice. */
  old?: Old
}
/** What a set had done before the app. Rates are counted in darts. */
export interface Old { darts: number; n180: number; f9: number | null; trebles: number; r2019: number; ones: number; fives: number; fewest: number; played: number; won: number; legsW: number; legsL: number }
export const empty = (): Agg => ({
  played: 0, won: 0, drawn: 0, lost: 0, legsW: 0, legsL: 0, setsW: 0, setsL: 0, starts: 0, holds: 0, oppStarts: 0, breaks: 0, decW: 0, decL: 0,
  points: 0, avgDarts: 0, darts: 0, visits: 0, busts: 0, bins: BINS.map(() => 0), over: OVER.map(() => 0),
  f9: 0, f9Darts: 0, f12: 0, f12Darts: 0, bestVisit: 0, bestLeg: 0, bestMatch: 0, fewest: 0, winDarts: 0,
  highOut: 0, outs100: 0, outsBy: [0, 0, 0], tries: 0, hits: 0, knownVisits: 0, chanceVisits: 0, coOpp: 0, coWon: 0,
  aimed: 0, aimedHit: 0, fields: {}, scoringFields: {}, doubles: {}, form: [],
})
const MAX = new Set(['bestVisit', 'bestLeg', 'bestMatch', 'highOut'])
export function merge(into: Agg, b: Agg): Agg {
  for (const k of Object.keys(b) as (keyof Agg)[]) {
    const v = b[k], t = into as unknown as Record<string, unknown>
    if (k === 'fewest') into.fewest = !into.fewest ? b.fewest : !b.fewest ? into.fewest : Math.min(into.fewest, b.fewest)
    else if (k === 'form') into.form.push(...b.form)
    else if (typeof v === 'number') t[k] = MAX.has(k) ? Math.max(t[k] as number, v) : (t[k] as number) + v
    else if (Array.isArray(v)) (v as number[]).forEach((n, i) => { (t[k] as number[])[i] += n })
    else if (k === 'doubles') for (const [f, [h, n]] of Object.entries(b.doubles)) { const c = into.doubles[f] ?? [0, 0]; into.doubles[f] = [c[0] + h, c[1] + n] }
    else for (const [f, n] of Object.entries(v as Record<Field, number>)) { const r = t[k] as Record<Field, number>; r[f] = (r[f] ?? 0) + n }
  }
  return into
}
const ratio = (a: number, b: number) => (b ? a / b : null)
/** Mean of a spreadsheet figure and the app's figure, weighted by darts thrown. */
const blend = (old: number | null | undefined, oldDarts: number, now: number | null, darts: number) => old == null || !oldDarts ? now : now === null || !darts ? old : (old * oldDarts + now * darts) / (oldDarts + darts)
export const avg3 = (a: Agg) => ratio(3 * a.points, a.avgDarts)
export const first9 = (a: Agg) => blend(a.old?.f9, a.old?.darts ?? 0, ratio(3 * a.f9, a.f9Darts), a.darts)
export const first12 = (a: Agg) => ratio(3 * a.f12, a.f12Darts)
export const doublesHit = (a: Agg) => ratio(a.hits, a.tries)
export const share = (a: Agg, test: (f: Field) => boolean) => ratio(Object.entries(a.fields).reduce((s, [f, n]) => s + (test(f) ? n : 0), 0), a.darts)
/** Share of darts, with the spreadsheet's count added where it has one. */
const shareAll = (a: Agg, test: (f: Field) => boolean, k: 'trebles' | 'r2019' | 'ones' | 'fives') => blend(a.old && ratio(a.old[k], a.old.darts), a.old?.[k] ? a.old.darts : 0, share(a, test), a.darts)
export const trebleRate = (a: Agg) => shareAll(a, isTreble, 'trebles')
export const rate2019 = (a: Agg) => shareAll(a, f => /^[SDT](19|20)$/.test(f), 'r2019')
export const numberRate = (a: Agg, n: number) => n === 1 || n === 5 ? shareAll(a, f => f.slice(1) === String(n), n === 1 ? 'ones' : 'fives') : share(a, f => f.slice(1) === String(n))
const cache = new WeakMap<MatchDoc, [Agg, Agg]>()
/** Statistics for both sides of one match. Live matches count only completed visits. */
export function matchStats(m: MatchDoc, onlyLeg?: number): [Agg, Agg] {
  if (onlyLeg === undefined) { const c = cache.get(m); if (c) return c }
  const st = replay(m.rules, m.starter, m.darts)
  const res: [Agg, Agg] = [empty(), empty()]
  for (const leg of st.legs) {
    if (onlyLeg !== undefined && leg.index !== onlyLeg) continue
    for (const s of [0, 1] as const) {
      const a = res[s]
      const vs = leg.visits.filter(v => v.side === s && v.outcome !== 'open')
      let lp = 0, ld = 0, physical = 0
      const flat: { p: number; bust: boolean }[] = []
      for (const v of vs) {
        const bust = v.outcome === 'bust', n = bust ? 3 : v.darts.length
        a.visits++; a.points += v.scored; a.avgDarts += n; lp += v.scored; ld += n
        if (bust) a.busts++
        else {
          a.bins[EDGE.filter(e => v.scored >= e).length]++
          OVER.forEach((o, i) => { if (v.scored >= o) a.over[i]++ })
        }
        a.bestVisit = Math.max(a.bestVisit, v.scored)
        for (const d of v.darts) {
          physical++; a.darts++
          a.fields[d.f] = (a.fields[d.f] ?? 0) + 1
          if (flat.length < 9) a.scoringFields[d.f] = (a.scoringFields[d.f] ?? 0) + 1
          if (d.a) { a.aimed++; if (d.a === d.f) a.aimedHit++ }
          flat.push({ p: d.effective, bust })
        }
        const t = attempts(v, m.rules.out)
        if (m.rules.out === 'double') {
          if (t.chance) {
            a.chanceVisits++
            if (t.known) { a.knownVisits++; a.tries += t.tries; if (t.hit) a.hits++ }
          }
          v.darts.forEach((d, i) => {
            const last = t.hit && i === v.darts.length - 1, target = last ? d.f : d.a
            if (target && isDouble(target) && t.known && t.chance) {
              const c = a.doubles[target] ?? [0, 0]
              a.doubles[target] = [c[0] + (d.f === target ? 1 : 0), c[1] + 1]
            }
          })
        }
        if (v.openedBefore && canFinish(v.before, 3, m.rules.out)) { a.coOpp++; if (t.hit) a.coWon++ }
        if (t.hit) {
          a.highOut = Math.max(a.highOut, v.before); if (v.before >= 100) a.outs100++
          a.outsBy[v.darts.length - 1]++
        }
      }
      for (const [n, k, kd] of [[9, 'f9', 'f9Darts'], [12, 'f12', 'f12Darts']] as const) {
        const w = flat.slice(0, n)
        if (w.length === n && !w.some(d => d.bust)) { a[k] += w.reduce((x, d) => x + d.p, 0); a[kd] += n }
      }
      if (leg.winner === undefined) continue
      a.bestLeg = Math.max(a.bestLeg, ld ? (3 * lp) / ld : 0)
      const won = leg.winner === s
      if (won) { a.legsW++; a.winDarts += physical; a.fewest = a.fewest ? Math.min(a.fewest, physical) : physical } else a.legsL++
      if (leg.starter === s) { a.starts++; if (won) a.holds++ } else { a.oppStarts++; if (won) a.breaks++ }
      const deciding = !m.rules.fixedLegs && m.rules.setsToWin === 1 && m.rules.legsToWin > 1 && leg.index === 2 * m.rules.legsToWin - 2
      if (deciding) { if (won) a.decW++; else a.decL++ }
    }
  }
  if (onlyLeg === undefined) {
    for (const s of [0, 1] as const) {
      const a = res[s]
      if (m.rules.setsToWin > 1) { a.setsW = st.setsWon[s]; a.setsL = st.setsWon[other(s)] }
      if (st.over) {
        a.played = 1; a.bestMatch = avg3(a) ?? 0
        const r = st.winner === 'draw' ? 'D' : st.winner === s ? 'W' : 'L'
        a[r === 'W' ? 'won' : r === 'D' ? 'drawn' : 'lost'] = 1; a.form = [r]
      }
    }
    cache.set(m, res)
  }
  return res
}
/** Adds up confirmed matches per dart set. */
export function collect(matches: MatchDoc[]): Map<string, Agg> {
  const out = new Map<string, Agg>()
  for (const m of inOrder(matches)) matchStats(m).forEach((a, s) => {
    const id = m.sides[s].playerId
    if (!out.has(id)) out.set(id, empty())
    merge(out.get(id)!, a)
  })
  return out
}
/** The spreadsheet figures of one set, or undefined if it has none. */
export function oldFigures(p: Player): Old | undefined {
  const l = p.legacy, cup = l?.cup ?? [], darts = l?.darts ?? 0
  if (!l || !(darts || cup.length || l.fewest || l.legs?.length)) return undefined
  const count = (rate?: number) => ((rate ?? 0) / 100) * darts, short = [l.fewest ?? 0, ...(l.legs ?? [])].filter(n => n > 0)
  return {
    darts, n180: l.n180 ?? 0, f9: l.first9 ?? null, trebles: count(l.treble), r2019: count(l.hit2019), ones: count(l.ones), fives: count(l.fives), fewest: short.length ? Math.min(...short) : 0,
    played: cup.length, won: cup.filter(c => c.legs[0] > c.legs[1]).length, legsW: cup.reduce((n, c) => n + c.legs[0], 0), legsL: cup.reduce((n, c) => n + c.legs[1], 0),
  }
}
/** App statistics that start from the spreadsheet figures. */
export function withOld(stats: Map<string, Agg>, players: Player[]): Map<string, Agg> {
  const out = new Map(stats)
  for (const p of players) { const old = oldFigures(p); if (old) out.set(p.id, { ...(stats.get(p.id) ?? empty()), old }) }
  return out
}
export function streak(form: Agg['form']): { current: string; longestWin: number } {
  let run = 0, longestWin = 0
  for (const f of form) { run = f === 'W' ? run + 1 : 0; longestWin = Math.max(longestWin, run) }
  const last = form.at(-1); let n = 0
  for (let i = form.length - 1; i >= 0 && form[i] === last; i--) n++
  return { current: last ? last + n : '—', longestWin }
}

export interface LegRecord { rank: number; darts: number; playerId: string; opponentId: string; checkout: number; t: number; matchId: string; leg: number; compId?: string
  /** From the spreadsheet: only the set and the darts are known. */
  old?: boolean }
/** Won 501 straight-in, double-out legs in 9 to 16 darts, or the shortest leg of every set. Sets in `players` bring their spreadsheet legs. */
export function legRecords(matches: MatchDoc[], bestOnly = false, players: Player[] = []): LegRecord[] {
  let r: LegRecord[] = []
  for (const p of players) {
    const { fewest, legs = [] } = p.legacy ?? {}
    for (const darts of fewest && !legs.includes(fewest) ? [fewest, ...legs] : legs) if (bestOnly || darts <= 16) r.push({ rank: 0, darts, playerId: p.id, opponentId: '', checkout: 0, t: 0, matchId: '', leg: 0, old: true })
  }
  for (const m of inOrder(matches)) if (isStandard(m.rules)) for (const l of replay(m.rules, m.starter, m.darts).legs) {
    if (l.winner === undefined) continue
    const mine = l.visits.filter(v => v.side === l.winner), darts = mine.reduce((n, v) => n + v.darts.length, 0)
    if (!bestOnly && darts > 16) continue
    const last = mine[mine.length - 1]
    r.push({ rank: 0, darts, playerId: m.sides[l.winner].playerId, opponentId: m.sides[other(l.winner)].playerId, checkout: last.before, t: last.darts[last.darts.length - 1].t, matchId: m.id, leg: l.index, compId: m.compId })
  }
  r.sort((a, b) => a.darts - b.darts || a.t - b.t || a.leg - b.leg)
  if (bestOnly) { const seen = new Set<string>(); r = r.filter(x => !seen.has(x.playerId) && seen.add(x.playerId)) }
  r.forEach((x, i) => { x.rank = i && r[i - 1].darts === x.darts ? r[i - 1].rank : i + 1 })
  return r
}
