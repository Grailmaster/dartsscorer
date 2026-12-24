import { fillPoints } from '../domain/pointdiff'
import { useSyncExternalStore } from 'react'
import * as db from './db'
import type { Competition, MatchDoc, Player } from '../domain/types'
import type { Rules } from '../domain/match'
import { widerElo } from '../domain/rating'
import { uid } from '../domain/util'

export interface Asset { id: string; mime: string; data: string }

export interface Settings {
  showCheckout: boolean; showTarget: boolean; animations: boolean; vibration: boolean
  showStats: boolean; scope: 'leg' | 'match'
  effects: boolean; caller: 'off' | 'scores' | 'full' | 'arena'; names: boolean; checkoutCalls: boolean; crowd: boolean; crowdScores: boolean; crowd80: boolean; crowdFinishes: boolean; crowdLaugh: boolean; crowdAww: boolean; crowdMurmur: boolean; volume: number; voice: string
  awake: boolean; favourites: Record<string, string>; minutesPerLeg: number
  /** Scoring darts of a set that count towards TOP. */
  topWindow: number
  showDrift: boolean
  lastRules: Rules; lastRated: boolean; lastPlayers: string[]
}
export const DEFAULTS: Settings = {
  showCheckout: true, showTarget: true, animations: true, vibration: true, showStats: true, scope: 'leg',
  effects: true, caller: 'full', names: true, checkoutCalls: true, crowd: true, crowdScores: true, crowd80: true, crowdFinishes: true, crowdLaugh: true, crowdAww: true, crowdMurmur: true, volume: 0.9, voice: '',
  awake: true, favourites: {}, minutesPerLeg: 3, topWindow: 2000, showDrift: true,
  lastRules: { start: 501, in: 'straight', out: 'double', legsToWin: 1, setsToWin: 1 }, lastRated: true, lastPlayers: [],
}
/** Identity of this data set, used to compare archives from different devices. */
export interface Meta { datasetId: string; revision: number; snapshotId?: string; ancestors: string[]; backedUpAt?: number; backedUpRevision?: number; changedAt?: number; /** Elo scale of the stored numbers. Missing means the first one. */ eloScale?: 2 }
export interface State {
  ready: boolean; readOnly: boolean; saveError: boolean; persisted: boolean | null
  players: Player[]; comps: Competition[]; matches: MatchDoc[]; assets: Asset[]; settings: Settings; meta: Meta
}
const fresh = (): Meta => ({ datasetId: uid(), revision: 0, ancestors: [], eloScale: 2 })
/** Moves start Elo and tournament entries of older data to the wider scale. Ratings follow, because they are replayed. */
export function rescale<T extends Pick<State, 'players' | 'comps' | 'meta'>>(d: T): T {
  if (d.meta.eloScale === 2) return d
  return { ...d, meta: { ...d.meta, eloScale: 2 }, players: d.players.map(p => ({ ...p, startElo: widerElo(p.startElo) })), comps: d.comps.map(c => ({ ...c, entries: c.entries.map(e => ({ ...e, elo: widerElo(e.elo) })) })) }
}
let state: State = { ready: false, readOnly: false, saveError: false, persisted: null, players: [], comps: [], matches: [], assets: [], settings: DEFAULTS, meta: fresh() }
const subs = new Set<() => void>()
const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach(f => f()) }
export const get = () => state
export const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export function useStore<T>(pick: (s: State) => T): T {
  return useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f) }, () => pick(state))
}

export async function load() {
  await db.open()
  // The first tab holds the lock for as long as it is open. Others only read.
  const writer = !navigator.locks || await new Promise<boolean>(done => { navigator.locks.request('dartsscorer-writer', { ifAvailable: true }, lock => { done(!!lock); return lock ? new Promise(() => {}) : undefined }).catch(() => done(true)) })
  const [players, comps, matches, assets, prefs] = await Promise.all([db.all<Player>('players'), db.all<Competition>('comps'), db.all<MatchDoc>('matches'), db.all<Asset>('assets'), db.all<{ id: string; value: unknown }>('prefs')])
  const p = Object.fromEntries(prefs.map(x => [x.id, x.value]))
  const stored = { players, comps, meta: (p.meta as Meta) ?? fresh() }, scaled = rescale(stored), filled = fillPoints(scaled.comps, matches), now = filled === scaled.comps ? scaled : { ...scaled, comps: filled }
  // Only the tab that may write converts the stored data, in one transaction and before anything else can be saved.
  if (now !== stored && writer) await db.write({ put: { players: now.players, comps: now.comps, prefs: [{ id: 'meta', value: now.meta }] as unknown as db.Doc[] } })
  set({ ready: true, ...now, matches, assets, settings: { ...DEFAULTS, ...(p.settings as Settings) }, readOnly: !writer })
  if (navigator.storage?.persisted) set({ persisted: await navigator.storage.persisted() })
}
export async function requestPersistence() { if (navigator.storage?.persist) set({ persisted: await navigator.storage.persist() }) }

export interface Commit { players?: Player[]; comps?: Competition[]; matches?: MatchDoc[]; assets?: Asset[]; settings?: Partial<Settings>; removeMatches?: string[]; removePlayers?: string[]; removeAssets?: string[]; removeComps?: string[] }
function upsert<T extends { id: string }>(list: T[], put?: T[], remove?: string[]): T[] {
  if (!put?.length && !remove?.length) return list
  const next = new Map(put?.map(x => [x.id, x])), gone = new Set(remove)
  const out = list.filter(x => !gone.has(x.id)).map(x => { const n = next.get(x.id); next.delete(x.id); return n ?? x })
  return [...out, ...next.values()]
}
let queue: Promise<unknown> = Promise.resolve()
/** Runs one change at a time. `make` sees the latest state. Memory changes only after the save succeeded. */
export function commit(make: (s: State) => Commit | null): Promise<State> {
  const job = queue.then(async () => {
    if (state.readOnly) throw new Error('Open in another tab. Read only.')
    const made = make(state)
    if (!made) return state
    // Results from a device with an older version arrive without points.
    const c = made.comps ? { ...made, comps: fillPoints(made.comps, [...state.matches, ...(made.matches ?? [])]) } : made
    const meta: Meta = { ...state.meta, revision: state.meta.revision + 1, changedAt: Date.now() }
    const settings = c.settings ? { ...state.settings, ...c.settings } : state.settings
    try {
      await db.write({
        put: { players: c.players, comps: c.comps, matches: c.matches, assets: c.assets, prefs: [{ id: 'meta', value: meta }, ...(c.settings ? [{ id: 'settings', value: settings }] : [])] as unknown as db.Doc[] },
        remove: { matches: c.removeMatches, players: c.removePlayers, assets: c.removeAssets, comps: c.removeComps },
      })
    } catch { set({ saveError: true }); throw new Error('Couldn’t save. Retry or export your data.') }
    set({
      saveError: false, meta, settings,
      players: upsert(state.players, c.players, c.removePlayers), comps: upsert(state.comps, c.comps, c.removeComps),
      matches: upsert(state.matches, c.matches, c.removeMatches), assets: upsert(state.assets, c.assets, c.removeAssets),
    })
    return state
  })
  queue = job.catch(() => {})
  return job
}
export async function markBackup(snapshotId: string) {
  const meta: Meta = { ...state.meta, snapshotId, ancestors: [...state.meta.ancestors, ...(state.meta.snapshotId ? [state.meta.snapshotId] : [])].slice(-200), backedUpAt: Date.now(), backedUpRevision: state.meta.revision }
  await db.write({ put: { prefs: [{ id: 'meta', value: meta } as db.Doc] } }); set({ meta })
}
export type Dataset = Pick<State, 'players' | 'comps' | 'matches' | 'assets' | 'settings' | 'meta'>
export const dataset = (): Dataset => { const { players, comps, matches, assets, settings, meta } = state; return { players, comps, matches, assets, settings, meta } }
/** Swaps the whole data set in one transaction and keeps the previous one for rollback. */
export async function replaceAll(from: Dataset, keepOld = true) {
  // Archives from older versions lack newer settings.
  const wide = rescale(from), d = { ...wide, comps: fillPoints(wide.comps, wide.matches), settings: { ...DEFAULTS, ...from.settings } }
  if (state.readOnly) throw new Error('Open in another tab. Read only.')
  await queue
  await db.write({
    clear: ['players', 'comps', 'matches', 'assets'], remove: { prefs: ['syncBase'] },
    put: { players: d.players, comps: d.comps, matches: d.matches, assets: d.assets, prefs: [{ id: 'meta', value: d.meta }, { id: 'settings', value: d.settings }] as unknown as db.Doc[], ...(keepOld ? { snapshots: [{ id: 'previous', at: Date.now(), data: dataset() } as db.Doc] } : {}) },
  })
  set(d)
}
/** Keeps a copy of everything as it is now, which Settings can bring back. */
export const keepCopy = () => db.write({ put: { snapshots: [{ id: 'previous', at: Date.now(), data: dataset() } as db.Doc] } })
export async function previousDataset(): Promise<{ at: number; data: Dataset } | undefined> { return (await db.all<{ id: string; at: number; data: Dataset }>('snapshots'))[0] }
