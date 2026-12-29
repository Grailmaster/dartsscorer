import { commit, get, type Commit } from './store'
import { decidesNext, editDart, isStandard, replay, type Dart, type Rules } from '../domain/match'
import { stageOf, findFixture, setResult, settle, withdraw, dependants } from '../domain/competition'
import type { Competition, MatchDoc, Outcome, Player } from '../domain/types'
import type { Field, Side } from '../domain/x01'
import { uid } from '../domain/util'
import { scored } from '../domain/pointdiff'
import { startFor } from '../domain/gauntlet'

export const liveMatch = (ms: MatchDoc[]) => ms.find(m => m.status === 'live')
const need = (id: string, ms: MatchDoc[]) => { const m = ms.find(m => m.id === id); if (!m) throw new Error('Data changed. Reload before continuing.'); return m }
const change = (id: string, f: (m: MatchDoc) => MatchDoc | null) => commit(s => { const m = need(id, s.matches); if (m.status !== 'live') return null; const n = f(m); return n && { matches: [n] } })
const ref = (p: Player) => ({ playerId: p.id, name: p.name, setup: p.setups.at(-1)?.version ?? 1 })

export async function startMatch(o: { a: string; b: string; rules: Rules; starter: Side; rated: boolean; comp?: Competition; fixtureId?: string }): Promise<string> {
  const id = uid()
  await commit(s => {
    if (liveMatch(s.matches)) throw new Error('Finish or abandon the current match first.')
    const a = s.players.find(p => p.id === o.a), b = s.players.find(p => p.id === o.b)
    if (!a || !b || a.id === b.id) throw new Error('Add a second player.')
    return {
      matches: [{ id, rules: o.rules, sides: [ref(a), ref(b)], starter: o.starter, status: 'live', rated: o.rated, darts: [], redo: [], ack: 0, mult: 'S', createdAt: Date.now(), revision: 1, compId: o.comp?.id, fixtureId: o.fixtureId }],
      ...(o.comp ? {} : { settings: { lastRules: o.rules, lastRated: o.rated, lastPlayers: [a.id, b.id] } }),
    }
  })
  return id
}
/** Books exactly one dart. Ignored while a leg summary or the final result is showing. */
export const recordDart = (id: string, f: Field) => change(id, m => {
  const st = replay(m.rules, m.starter, m.darts)
  if (st.over || waiting(m)) return null
  const d: Dart = { f, t: Date.now(), o: -new Date().getTimezoneOffset(), ...(m.target ? { a: m.target } : {}) }
  const { target: _t, ...rest } = m
  return { ...rest, darts: [...m.darts, d], redo: [], mult: 'S' }
})
/** True while a finished leg still has to be closed with "Next leg". */
export const waiting = (m: MatchDoc) => { const st = replay(m.rules, m.starter, m.darts); return !st.over && st.legs.filter(l => l.winner !== undefined).length > m.ack }
export const nextLeg = (id: string) => change(id, m => ({ ...m, ack: replay(m.rules, m.starter, m.darts).legs.filter(l => l.winner !== undefined).length }))
/** Sets who throws first in the deciding leg, and closes the summary of the leg before. */
export const startDecider = (id: string, side: Side) => change(id, m => { const st = replay(m.rules, m.starter, m.darts); return waiting(m) && decidesNext(m.rules, st.setsWon, st.setLegs) ? { ...m, rules: { ...m.rules, decider: side }, ack: m.ack + 1 } : null })
/** Settles a drawn match with one more leg started by `side`, or by a bull-off won by `side`. */
export const settleDraw = (id: string, how: 'extra' | 'shootout', side: Side) => change(id, m => replay(m.rules, m.starter, m.darts).winner !== 'draw' ? null : { ...m, rules: { ...m.rules, [how]: side }, ack: how === 'extra' ? m.rules.fixedLegs! : m.ack })
export const undo = (id: string) => change(id, m => {
  // Step back over the settlement of a drawn match before taking back a dart.
  if (m.rules.shootout !== undefined || (m.rules.extra !== undefined && replay(m.rules, m.starter, m.darts).legs.length === m.rules.fixedLegs)) {
    const { shootout: _s, extra: _e, ...rules } = m.rules
    return { ...m, rules, ack: Math.min(m.ack, rules.fixedLegs! - 1) }
  }
  if (!m.darts.length) return null
  const darts = m.darts.slice(0, -1), done = replay(m.rules, m.starter, darts).legs.filter(l => l.winner !== undefined).length
  const { target: _t, ...rest } = m
  return { ...rest, darts, redo: [m.darts[m.darts.length - 1], ...m.redo], ack: Math.min(m.ack, done), mult: 'S' }
})
export const redo = (id: string) => change(id, m => {
  if (!m.redo.length) return null
  const done = replay(m.rules, m.starter, m.darts).legs.filter(l => l.winner !== undefined).length
  return { ...m, ack: done, darts: [...m.darts, m.redo[0]], redo: m.redo.slice(1), mult: 'S' }
})
export const setMult = (id: string, mult: MatchDoc['mult']) => change(id, m => ({ ...m, mult: m.mult === mult ? 'S' : mult }))
export const setTarget = (id: string, target?: Field) => change(id, m => ({ ...m, target }))
export const applyEdit = (id: string, index: number, patch: Partial<Dart>, cut: boolean) => change(id, m => {
  const { darts } = editDart(m.rules, m.starter, m.darts, index, patch)
  const kept = cut ? darts.slice(0, index + 1) : darts
  const used = replay(m.rules, m.starter, kept).used
  const next = kept.slice(0, used), done = replay(m.rules, m.starter, next).legs.filter(l => l.winner !== undefined).length
  return { ...m, darts: next, redo: [], ack: Math.min(m.ack, done) }
})
export const abandon = (id: string) => commit(s => { const m = need(id, s.matches); return m.corrects ? { removeMatches: [id] } : { matches: [{ ...m, status: 'abandoned', finishedAt: Date.now(), redo: [] }] } })

const outcomeOf = (m: MatchDoc): Outcome => { const st = replay(m.rules, m.starter, m.darts); return { kind: 'played', winner: st.winner!, legs: st.legsWon, sets: st.setsWon, points: [...scored(m)] } }
/** Later matches that a corrected result would archive. */
export function correctionImpact(m: MatchDoc): string[] {
  const s = get(), c = s.comps.find(c => c.id === m.compId)
  if (!m.corrects || !c || !m.fixtureId) return []
  return setResult(c, m.fixtureId, m.corrects, outcomeOf(m)).archived
}
/** Publishes the result once. Table, bracket and ratings follow from the same transaction. */
export const confirmMatch = (id: string) => commit(s => {
  const m = need(id, s.matches)
  if (m.status !== 'live' || !replay(m.rules, m.starter, m.darts).over) return null
  const now = Date.now(), out: Commit = {}
  const orig = m.corrects ? need(m.corrects, s.matches) : null
  const { target: _t, corrects: _c, ...own } = m, base: typeof own = { ...own }
  // The tournament was deleted on another device during the match, so this becomes a single match.
  if (m.compId && !s.comps.some(c => c.id === m.compId)) { delete base.compId; delete base.fixtureId }
  const final: MatchDoc = orig
    ? { ...orig, rules: m.rules, darts: m.darts, revision: orig.revision + 1, history: [...(orig.history ?? []), { darts: orig.darts, rules: orig.rules, replacedAt: now }] }
    : { ...base, status: 'final', redo: [], mult: 'S', finishedAt: now, finalSeq: Math.max(0, ...s.matches.map(x => x.finalSeq ?? 0)) + 1 }
  out.matches = [final]
  if (orig) out.removeMatches = [id]
  const c = s.comps.find(c => c.id === m.compId)
  if (c && m.fixtureId && findFixture(c, m.fixtureId)) {
    const r = setResult(c, m.fixtureId, final.id, outcomeOf(m))
    out.comps = [r.comp]
    // Another device may have sent a result for this fixture in the meantime. Only one may count.
    const other = findFixture(c, m.fixtureId)!.matchId
    if (other && other !== final.id) out.matches.push(...s.matches.filter(x => x.id === other).map(x => ({ ...x, status: 'void' as const })))
    out.matches.push(...s.matches.filter(x => r.archived.includes(x.id)).map(x => ({ ...x, status: 'void' as const })))
  }
  return out
})
const hasNextSeason = (id?: string) => !!id && get().comps.some(c => c.parentId === id)
export async function correctMatch(id: string): Promise<string> {
  const nid = uid()
  await commit(s => {
    if (liveMatch(s.matches)) throw new Error('Finish or abandon the current match first.')
    const m = need(id, s.matches)
    if (hasNextSeason(m.compId)) throw new Error('The next season has already been created from this result.')
    return { matches: [{ ...m, id: nid, corrects: id, status: 'live', finalSeq: undefined, finishedAt: undefined, history: undefined, redo: [], ack: replay(m.rules, m.starter, m.darts).legs.length }] }
  })
  return nid
}
export function voidImpact(m: MatchDoc): number {
  const c = get().comps.find(c => c.id === m.compId)
  return c && m.fixtureId ? dependants(c, m.fixtureId).filter(f => f.matchId).length : 0
}
export const voidMatch = (id: string) => commit(s => {
  const m = need(id, s.matches), c = s.comps.find(c => c.id === m.compId)
  if (hasNextSeason(m.compId)) throw new Error('The next season has already been created from this result.')
  if (liveMatch(s.matches)) throw new Error('Finish or abandon the current match first.')
  const out: Commit = { matches: [{ ...m, status: 'void' }] }
  if (c && m.fixtureId) {
    const r = setResult(c, m.fixtureId, undefined, null)
    out.comps = [r.comp]; out.matches!.push(...s.matches.filter(x => r.archived.includes(x.id)).map(x => ({ ...x, status: 'void' as const })))
  }
  return out
})
export const activeCompsOf = (id: string) => get().comps.filter(c => c.status === 'active' && (c.waitlist.includes(id) || c.entries.some(e => e.id === id && e.state === 'active')))
/** Marks a set as sold or resting and withdraws it from running tournaments. */
export const retire = (id: string) => commit(s => {
  const p = s.players.find(p => p.id === id)!, live = liveMatch(s.matches)
  if (live?.sides.some(x => x.playerId === id)) throw new Error('Finish or abandon the current match first.')
  return { players: [{ ...p, active: false, retiredOn: new Date().toISOString().slice(0, 10) }], comps: activeCompsOf(id).map(c => withdraw(c, id)) }
})
export const reactivate = (id: string) => commit(s => { const { retiredOn: _r, ...p } = s.players.find(p => p.id === id)!; return { players: [{ ...p, active: true }] } })
export const savePlayer = (p: Player) => commit(() => ({ players: [p] }))
export const saveComp = (c: Competition) => commit(() => ({ comps: [settle(structuredClone(c))] }))
/** Deletes a tournament with all its matches, also one in progress. Ratings and statistics follow from the matches that are left. */
export const deleteComp = (id: string) => commit(s => ({ removeComps: [id], removeMatches: s.matches.filter(m => m.compId === id).map(m => m.id) }))
/** Takes a tournament out of the lists or brings it back. Its matches count either way. */
export const archiveComp = (id: string, on: boolean) => commit(s => { const c = s.comps.find(c => c.id === id); if (!c) return null; const { archived: _a, ...rest } = c; return { comps: [on ? { ...rest, archived: true } : rest] } })
/** Gauntlet: lets the tested set continue from the estimate, or brings back its old start value. The matches stay and are rated again. */
export const adoptElo = (id: string, elo: number | null) => commit(s => {
  const c = s.comps.find(c => c.id === id), p = s.players.find(p => p.id === c?.config.tested)
  if (!c || !p) return null
  const { startBefore, ...config } = c.config, before = startBefore ?? p.startElo
  return { players: [{ ...p, startElo: elo === null ? before : startFor(s.players, s.matches, p.id, elo) }], comps: [{ ...c, revision: c.revision + 1, config: elo === null ? config : { ...config, startBefore: before } }] }
})
export const ratedByDefault = (r: Rules) => isStandard(r)
export { stageOf }
