import type { Commit, Asset } from './store'
import type { Competition, MatchDoc, Player, Stage } from '../domain/types'
import { allFixtures, settle } from '../domain/competition'
import { norm } from '../domain/util'

export type Rec = { id: string }
/** Records by file, then by id. */
export type Files = Record<string, Record<string, Rec>>
/** What both sides last agreed on. Matches and photos are kept as a checksum only. */
export type Base = Record<string, Record<string, Rec | string>>
export interface Local { players: Player[]; comps: Competition[]; matches: MatchDoc[]; assets: Asset[] }
export const PLAYERS = 'players.json', COMPS = 'tournaments.json'

const cache = new WeakMap<object, string>()
/** JSON with sorted keys and without empty fields, so that equal records give equal text on every device. */
export function canon(v: unknown): string {
  if (v === undefined) return 'undefined'
  if (v === null || typeof v !== 'object') return JSON.stringify(v)
  const c = cache.get(v); if (c) return c
  const s = Array.isArray(v) ? `[${v.map(x => x === undefined ? 'null' : canon(x)).join(',')}]`
    : `{${Object.keys(v).filter(k => (v as Record<string, unknown>)[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}`
  cache.set(v, s)
  return s
}
const marks = new WeakMap<object, string>()
/** Short checksum of a record (cyrb53). */
export function mark(v: Rec): string {
  const c = marks.get(v); if (c) return c
  const s = canon(v); let a = 0xdeadbeef, b = 0x41c6ce57
  for (let i = 0; i < s.length; i++) { const x = s.charCodeAt(i); a = Math.imul(a ^ x, 2654435761); b = Math.imul(b ^ x, 1597334677) }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  const m = `${s.length}.${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`
  marks.set(v, m)
  return m
}
export const same = (x: Rec | undefined, b: Rec | string | undefined) => x === undefined || b === undefined ? x === b : typeof b === 'string' ? mark(x) === b : canon(x) === canon(b)

const day = (t: number) => new Date(t).toISOString().slice(0, 10)
/** Splits the data into files. A running match stays on its device until it is confirmed. */
export function toFiles(l: Local): Files {
  const out: Files = {}, add = (path: string, r: Rec) => { (out[path] ??= {})[r.id] = r }
  l.players.forEach(p => add(PLAYERS, p)); l.comps.forEach(c => add(COMPS, c))
  l.matches.filter(m => m.status !== 'live').forEach(m => add(`matches/${day(m.createdAt)}.json`, m))
  l.assets.forEach(a => add(`photos/${a.id}.json`, a))
  return out
}
export const toBase = (path: string, recs: Record<string, Rec>): Base[string] => path === PLAYERS || path === COMPS ? recs : Object.fromEntries(Object.entries(recs).map(([id, r]) => [id, mark(r)]))
export const write = (recs: Record<string, Rec>) => `[\n${Object.keys(recs).sort().map(id => canon(recs[id])).join(',\n')}\n]\n`
export function read(text: string): Record<string, Rec> {
  const list = JSON.parse(text) as Rec[]
  if (!Array.isArray(list) || list.some(r => typeof r?.id !== 'string')) throw new Error('The online data is damaged. Nothing was changed on this device.')
  return Object.fromEntries(list.map(r => [r.id, r]))
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const hasIds = (v: unknown): v is Rec[] => Array.isArray(v) && v.length > 0 && v.every(x => isObj(x) && typeof x.id === 'string')
const words = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string')
/** A result belongs together and is never mixed from two devices. */
const whole = (v: unknown) => isObj(v) && 'winner' in v && 'kind' in v
/**
 * Three-way merge. A change on one side wins over no change on the other. If both changed the same value,
 * this device wins; without a common base the online value wins.
 */
export function merge3(base: unknown, mine: unknown, theirs: unknown): unknown {
  const b = canon(base), m = canon(mine), t = canon(theirs)
  if (m === t || t === b) return mine
  if (m === b) return theirs
  if (mine === undefined || theirs === undefined) return mine ?? theirs
  if (isObj(mine) && isObj(theirs) && !whole(mine) && !whole(theirs)) {
    const o = isObj(base) ? base : {}, out: Record<string, unknown> = {}
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) { const v = merge3(o[k], mine[k], theirs[k]); if (v !== undefined) out[k] = v }
    return out
  }
  if ((hasIds(mine) || hasIds(theirs)) && Array.isArray(mine) && Array.isArray(theirs) && [...mine, ...theirs].every(x => isObj(x) && typeof x.id === 'string')) {
    const by = (l: unknown) => new Map((Array.isArray(l) ? l as Rec[] : []).map(x => [x.id, x])), B = by(base), M = by(mine), T = by(theirs)
    return [...new Set([...T.keys(), ...M.keys()])].map(id => merge3(B.get(id), M.get(id), T.get(id))).filter(x => x !== undefined)
  }
  if (words(mine) && words(theirs)) { const o = new Set(words(base) ? base : []), M = new Set(mine), T = new Set(theirs); return [...new Set([...theirs, ...mine])].filter(x => o.has(x) ? M.has(x) && T.has(x) : true) }
  return base === undefined ? theirs : mine
}
function mergeComp(base: unknown, mine: Competition, theirs: Competition): Competition {
  const c = structuredClone(merge3(base, mine, theirs)) as Competition, seen = new Map<string, Stage>()
  // Both devices may have drawn the same stage. The one with results stays.
  for (const s of c.stages) { const k = `${s.type}/${s.name}/${s.division ?? ''}`, old = seen.get(k); if (!old || (!old.fixtures.some(f => f.matchId) && s.fixtures.some(f => f.matchId))) seen.set(k, s) }
  c.stages = [...seen.values()]
  return settle(c)
}
const mergeMatch = (a: MatchDoc, b: MatchDoc) => a.revision !== b.revision ? (a.revision > b.revision ? a : b) : a.status === 'void' ? a : b

/** Works out what this device has to change. `theirs` holds only the files that changed online. */
export function reconcile(local: Local & { lastPlayers: string[] }, theirs: Files, base: Base): Commit | null {
  const out: Required<Pick<Commit, 'players' | 'comps' | 'matches' | 'assets' | 'removePlayers' | 'removeMatches' | 'removeComps'>> = { players: [], comps: [], matches: [], assets: [], removePlayers: [], removeMatches: [], removeComps: [] }
  let l: Local = local, lastPlayers: string[] | undefined
  // The same set may have been added on both devices, for example from the same Excel list. It keeps its online identity.
  const online = Object.values(theirs[PLAYERS] ?? {}) as Player[], known = new Set(local.players.map(p => p.id)), byName = new Map(online.filter(p => !known.has(p.id)).map(p => [norm(p.name), p.id]))
  const ids = new Map(local.players.filter(p => !base[PLAYERS]?.[p.id] && byName.has(norm(p.name)) && !theirs[PLAYERS]?.[p.id]).map(p => [p.id, byName.get(norm(p.name))!]))
  if (ids.size) {
    const swap = <T,>(v: T): T => { const s = JSON.stringify(v), n = s.replace(/"([^"\\]+)"/g, (all, x: string) => ids.has(x) ? `"${ids.get(x)}"` : all); return n === s ? v : JSON.parse(n) }
    l = { ...local, players: local.players.map(p => ids.has(p.id) ? { ...p, id: ids.get(p.id)! } : p), comps: local.comps.map(swap), matches: local.matches.map(swap) }
    out.removePlayers.push(...ids.keys()); lastPlayers = swap(local.lastPlayers)
    out.comps.push(...l.comps.filter((c, i) => c !== local.comps[i])); out.matches.push(...l.matches.filter((m, i) => m !== local.matches[i]))
  }
  const mine = toFiles(l), put = (list: Rec[], r: Rec) => { const i = list.findIndex(x => x.id === r.id); if (i < 0) list.push(r); else list[i] = r }
  // A tournament that both sides knew and one side deleted stays deleted, with all its matches, whatever the other side changed.
  const deleted = new Set(Object.keys(base[COMPS] ?? {}).filter(id => !mine[COMPS]?.[id] || (theirs[COMPS] && !theirs[COMPS][id])))
  for (const [path, remote] of Object.entries(theirs)) {
    const here = mine[path] ?? {}, was = base[path] ?? {}, [list, gone] = path === PLAYERS ? [out.players, null] : path === COMPS ? [out.comps, out.removeComps] : path.startsWith('matches/') ? [out.matches, out.removeMatches] : [out.assets, null]
    for (const id of new Set([...Object.keys(here), ...Object.keys(remote)])) {
      const m = here[id], t = remote[id], b = was[id]
      if (path === COMPS && deleted.has(id)) { if (m) out.removeComps.push(id); continue }
      if (canon(m) === canon(t) || same(t, b)) continue
      if (!t) { if (gone && same(m, b)) gone.push(id); continue }
      if (!m || same(m, b)) { put(list, t); continue }
      put(list, path === COMPS ? mergeComp(b, m as Competition, t as Competition) : path === PLAYERS ? merge3(b, m, t) as Rec : path.startsWith('matches/') ? mergeMatch(m as MatchDoc, t as MatchDoc) : t)
    }
  }
  if (deleted.size) {
    out.comps = out.comps.filter(c => !deleted.has(c.id)); out.matches = out.matches.filter(m => !m.compId || !deleted.has(m.compId))
    // A running match goes on and then counts as a single match.
    out.removeMatches = [...new Set([...out.removeMatches, ...l.matches.filter(m => m.compId && deleted.has(m.compId) && (m.status !== 'live' || m.corrects)).map(m => m.id)])]
  }
  // A set that only got its online identity has to be saved under it as well.
  for (const p of l.players) if ([...ids.values()].includes(p.id) && !out.players.some(x => x.id === p.id)) out.players.push(theirs[PLAYERS][p.id] as Player)
  // If a fixture was played on both devices, only the result in the table counts.
  const comps = new Map([...l.comps, ...out.comps].map(c => [c.id, c])), all = new Map([...l.matches, ...out.matches].map(m => [m.id, m]))
  for (const c of out.comps) { const counted = new Map(allFixtures(comps.get(c.id)!).map(f => [f.id, f.matchId])); for (const m of all.values()) if (m.compId === c.id && m.status === 'final' && m.fixtureId && counted.get(m.fixtureId) && counted.get(m.fixtureId) !== m.id) put(out.matches, { ...m, status: 'void' } as MatchDoc) }
  const used = Object.values(out).some(x => x.length)
  return used ? { ...out, ...(lastPlayers ? { settings: { lastPlayers } } : {}) } : null
}
