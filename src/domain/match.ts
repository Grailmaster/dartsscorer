import { points, throwDart, type Field, type InRule, type OutRule, type Side } from './x01'
import { directFinish, routes } from './checkout'

export interface Rules {
  start: number; in: InRule; out: OutRule
  /** Legs needed for a set (or for the match when setsToWin is 1). */
  legsToWin: number; setsToWin: number
  /** Play exactly this many legs; a draw is possible. */
  fixedLegs?: number
  /** Deciding set needs two clear legs, with one sudden-death leg at 5–5. */
  winByTwo?: boolean
  /** Who throws first in the deciding leg, if that was settled apart from the usual order. */
  decider?: Side
  /** A drawn match with fixed legs goes on for one more leg, started by this side. */
  extra?: Side
  /** A drawn match with fixed legs was settled by a bull-off, won by this side. */
  shootout?: Side
}
/** One physical dart. t = time in ms, o = minutes east of UTC when it was thrown. */
export interface Dart { f: Field; a?: Field; t: number; o: number }

export interface ThrownDart extends Dart { index: number; rest: number; effective: number; before: number }
export interface Visit {
  side: Side; before: number; after: number; openedBefore: boolean; openedAfter: boolean
  scored: number; darts: ThrownDart[]; outcome: 'open' | 'scored' | 'bust' | 'win'
}
export interface Leg { index: number; set: number; starter: Side; visits: Visit[]; winner?: Side }
export interface MatchState {
  legs: Leg[]; legsWon: [number, number]; setsWon: [number, number]
  /** Legs won in the current set. */
  setLegs: [number, number]
  toThrow: Side; rest: [number, number]; opened: [boolean, boolean]
  visit: Visit | null; dartsLeft: number
  over: boolean; winner?: Side | 'draw'
  /** Darts accepted. Fewer than supplied means that the rest came after the end. */
  used: number
}
export const other = (s: Side): Side => (s === 0 ? 1 : 0)

export function legStarter(first: Side, set: number, legInSet: number): Side {
  return ((first + set + legInSet) % 2) as Side
}

/** True when the next leg decides the match and both sides have won the same number so far. */
export function decidesNext(r: Rules, setsWon: [number, number], setLegs: [number, number]): boolean {
  if (r.fixedLegs || (r.setsToWin === 1 && r.legsToWin === 1)) return false
  if (setsWon[0] !== r.setsToWin - 1 || setsWon[1] !== r.setsToWin - 1) return false
  const need = r.winByTwo && r.setsToWin > 1 && r.legsToWin === 3 ? 5 : r.legsToWin - 1
  return setLegs[0] === need && setLegs[1] === need
}

const cache = new WeakMap<Dart[], { rules: Rules; starter: Side; state: MatchState }>()
/** Rebuilds the full match from its darts. The dart list is the only source of truth. */
export function replay(rules: Rules, starter: Side, darts: Dart[]): MatchState {
  const c = cache.get(darts)
  if (c && c.rules === rules && c.starter === starter) return c.state
  const legs: Leg[] = []
  const legsWon: [number, number] = [0, 0], setsWon: [number, number] = [0, 0]
  let setLegs: [number, number] = [0, 0]
  let set = 0, legInSet = 0, over = false, winner: Side | 'draw' | undefined, used = 0
  let rest: [number, number] = [rules.start, rules.start]
  let opened: [boolean, boolean] = [rules.in === 'straight', rules.in === 'straight']
  let toThrow: Side = starter
  let leg: Leg | null = null, visit: Visit | null = null

  const first = (): Side => rules.fixedLegs && legsWon[0] + legsWon[1] === rules.fixedLegs && rules.extra !== undefined ? rules.extra
    : rules.decider !== undefined && decidesNext(rules, setsWon, setLegs) ? rules.decider : legStarter(starter, set, legInSet)

  for (const [index, d] of darts.entries()) {
    if (over) break
    if (!leg) {
      rest = [rules.start, rules.start]
      opened = [rules.in === 'straight', rules.in === 'straight']
      toThrow = first()
      leg = { index: legs.length, set, starter: toThrow, visits: [] }
      legs.push(leg)
    }
    const s: Side = toThrow
    if (!visit) {
      visit = { side: s, before: rest[s], after: rest[s], openedBefore: opened[s], openedAfter: opened[s], scored: 0, darts: [], outcome: 'open' }
      leg.visits.push(visit)
    }
    const r = throwDart(rest[s], opened[s], d.f, rules.in, rules.out)
    visit.darts.push({ ...d, index, rest: r.rest, effective: r.effective, before: rest[s] })
    used++
    if (r.outcome === 'bust') {
      rest[s] = visit.before; opened[s] = visit.openedBefore
      visit.scored = 0; visit.after = visit.before; visit.openedAfter = visit.openedBefore; visit.outcome = 'bust'
    } else {
      rest[s] = r.rest; opened[s] = r.opened
      visit.scored = visit.before - r.rest; visit.after = r.rest; visit.openedAfter = r.opened
      if (r.outcome === 'win') visit.outcome = 'win'
      else if (visit.darts.length === 3) visit.outcome = 'scored'
    }
    if (visit.outcome === 'open') continue
    const won: boolean = visit.outcome === 'win'
    visit = null
    if (!won) { toThrow = other(s); continue }
    leg.winner = s; leg = null
    legsWon[s]++; setLegs[s]++; legInSet++
    if (rules.fixedLegs) {
      const level = legsWon[0] === legsWon[1]
      if (legs.length >= rules.fixedLegs && !(level && rules.extra !== undefined)) {
        over = true
        winner = level ? rules.shootout ?? 'draw' : legsWon[0] > legsWon[1] ? 0 : 1
      }
    } else {
      const deciding = rules.setsToWin > 1 && setsWon[0] === rules.setsToWin - 1 && setsWon[1] === rules.setsToWin - 1
      const lead = setLegs[s] - setLegs[other(s)]
      const setDone = rules.winByTwo && deciding && rules.legsToWin === 3
        ? (setLegs[s] >= 3 && lead >= 2) || setLegs[s] === 6
        : setLegs[s] >= rules.legsToWin
      if (setDone) {
        setsWon[s]++
        if (setsWon[s] >= rules.setsToWin) { over = true; winner = s }
        else { set++; legInSet = 0; setLegs = [0, 0] }
      }
    }
    toThrow = first()
    if (!over) { rest = [rules.start, rules.start]; opened = [rules.in === 'straight', rules.in === 'straight'] }
  }
  const state: MatchState = {
    legs, legsWon, setsWon, setLegs, toThrow, rest, opened, visit,
    dartsLeft: visit ? 3 - visit.darts.length : 3, over, winner, used,
  }
  cache.set(darts, { rules, starter, state })
  return state
}

/** Smallest and largest number of legs a match can take. */
export function legRange(r: Rules): [number, number] {
  if (r.fixedLegs) return [r.fixedLegs, r.fixedLegs]
  const S = r.setsToWin, L = r.legsToWin
  return [S * L, (2 * S - 1) * (2 * L - 1) + (r.winByTwo && L === 3 && S > 1 ? 6 : 0)]
}

export const isStandard = (r: Rules) => r.start === 501 && r.in === 'straight' && r.out === 'double'
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
export const poolOf = (r: Rules) => `${r.start} · ${cap(r.in)} In · ${cap(r.out)} Out`
export function describe(r: Rules): string {
  const f = r.fixedLegs ? `All ${r.fixedLegs} legs`
    : r.setsToWin > 1 ? `Best of ${2 * r.setsToWin - 1} sets · first to ${r.legsToWin} legs`
      : r.legsToWin === 1 ? 'One leg' : `Best of ${2 * r.legsToWin - 1} legs`
  return `${f} · ${r.start} ${cap(r.out)} Out${r.in === 'straight' ? '' : ` · ${cap(r.in)} In`}`
}

/** The field that would have finished, for a missed dart without a recorded target. In double out from 40 down (even) or 50.
 *  At 50, a single that leaves a double was evidently a set-up shot and not a try at the bull. */
function likelyFinish(d: Visit['darts'][number]): Field | null {
  if (d.before === 50) { const left = 50 - points(d.f); return d.f[0] === 'S' && d.f !== 'SB' && left <= 40 && left % 2 === 0 ? null : 'DB' }
  return `D${d.before / 2}` as Field
}

export interface Attempts {
  chance: boolean
  /** False if misses cannot be judged: outside double out several fields finish, so the target must be recorded. */
  known: boolean
  /** True if a miss had no recorded target and was judged from the score. */
  guessed: boolean
  tries: number; hit: boolean
  /** The field tried with each attempt, in order. */
  targets: Field[]
}
/** Finish attempts in one visit. A recorded target always decides. */
export function attempts(v: Visit, out: OutRule): Attempts {
  const targets: Field[] = [], hit = v.outcome === 'win'
  let chance = false, known = true, guessed = false
  for (const d of v.darts) {
    // A dart that is not open yet cannot be judged as a finish attempt.
    if (!v.openedBefore && !v.openedAfter) continue
    const wins = hit && d === v.darts[v.darts.length - 1]
    if (!wins && !routes(d.before, 1, out).length) continue
    chance = true
    if (wins) targets.push(d.f)
    else if (d.a) { if (directFinish(d.before, d.a, out)) targets.push(d.a) }
    else if (out !== 'double') known = false
    else { guessed = true; const f = likelyFinish(d); if (f) targets.push(f) }
  }
  return { chance, known, guessed, tries: targets.length, hit, targets }
}

export interface EditCheck { darts: Dart[]; conflict: number }
/** Replaces one dart. `conflict` counts later darts that would now belong to another visit, side or leg. */
export function editDart(rules: Rules, starter: Side, darts: Dart[], index: number, change: Partial<Dart>): EditCheck {
  const next = darts.map((d, i) => (i === index ? { ...d, ...change } : d))
  if (change.a === undefined && 'a' in change) delete next[index].a
  const place = (list: Dart[]) => {
    const m: string[] = []
    for (const l of replay(rules, starter, list).legs) l.visits.forEach((v, vi) => v.darts.forEach(d => { m[d.index] = `${l.index}/${vi}/${v.side}` }))
    return m
  }
  const a = place(darts), b = place(next)
  let conflict = 0
  for (let i = index + 1; i < darts.length; i++) if (a[i] !== b[i]) conflict++
  return { darts: next, conflict }
}
