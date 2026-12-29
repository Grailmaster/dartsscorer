import type { Dart, Rules } from './match'
import type { Field, Side } from './x01'

export interface Setup { version: number; validFrom: string; model?: string; weightG?: number; shaft?: string; flight?: string; point?: string }
/** A cup result from the spreadsheet, stored with both sets. */
export interface OldCup { season: number; round: string; rival: string; legs: [number, number] }
/** Figures brought in from an earlier spreadsheet. They have no dates. Statistics start from them, and a new import replaces them. */
export interface Legacy { first9?: number; average?: number; darts?: number; n180?: number; treble?: number; hit2019?: number; score?: number; ones?: number; fives?: number; fewest?: number; league?: string; settled?: string
  /** Darts of single short legs from the spreadsheet's best list. */
  legs?: number[]; cup?: OldCup[]; titles?: { season: number; place: 1 | 2 | 3 | 'cup' }[] }
/** One dart set. */
export interface Player {
  id: string; name: string; active: boolean; startElo: number; eloSource: 'entered' | 'estimated'
  brand?: string; model?: string; weightG?: number; tungsten?: number; lengthMm?: number; diameterMm?: number
  /** 1 = smooth, 5 = very strong grip, in quarter steps. */
  grip?: number
  year?: number; price?: number
  /** Country code, 'NONE' for no flag, or empty to follow the brand. */
  flag?: string
  photoId?: string; shaft?: string; flight?: string; point?: string
  notes?: string; alias?: string; acquiredOn?: string; retiredOn?: string; favourite?: boolean
  setups: Setup[]; legacy?: Legacy; createdAt: number
}
export interface SideRef { playerId: string; name: string; setup: number }
export interface MatchDoc {
  id: string; rules: Rules; sides: [SideRef, SideRef]; starter: Side
  status: 'live' | 'final' | 'abandoned' | 'void'; rated: boolean
  darts: Dart[]; redo: Dart[]
  /** Legs whose summary has been closed. */
  ack: number
  mult: 'S' | 'D' | 'T'; target?: Field
  createdAt: number; finishedAt?: number; finalSeq?: number; revision: number
  compId?: string; fixtureId?: string
  /** Set on a working copy that corrects a confirmed match. */
  corrects?: string
  history?: { darts: Dart[]; rules?: Rules; replacedAt: number }[]
}
export interface Outcome { kind: 'played' | 'walkover' | 'bye'; winner: Side | 'draw'; legs: [number, number]; sets: [number, number]; /** Points scored over all legs. Missing in results from before this counted for the ranking. */ points?: [number, number] }
export interface Fixture {
  id: string; round: number; slot: number; a: string | null; b: string | null
  srcA?: string; srcB?: string; starter: Side; rules?: Rules; matchId?: string; outcome?: Outcome; cancelled?: boolean
}
/** Why a Swiss round was drawn this way. `gap` is the sum of point differences in its pairs. */
export interface SwissDraw { round: number; rematches: string[][]; gap: number; bye?: string }
export interface Stage { id: string; type: 'table' | 'qualify' | 'bracket' | 'playoff' | 'swiss'; name: string; division?: number; fixtures: Fixture[]; draws?: SwissDraw[] }
export interface Entry { id: string; seed: number; elo: number; division?: number; state: 'active' | 'withdrawn' }
export interface CompConfig {
  rules: Rules; rated: boolean
  schedule?: 'single' | 'double' | 'games'; games?: number
  divisions?: number; size?: number; playoffRules?: Rules
  /** Gauntlet: the set under test, and its start Elo before the estimate was taken over. */
  tested?: string; startBefore?: number
  /** Number of rounds in a Swiss tournament. */
  rounds?: number
  /** Main draw size for cups. */
  field?: number
  /** Legs to win by players left, e.g. {64: 4, 32: 5}. 0 = qualifying. */
  legsByRound?: Record<number, number>
}
export interface Competition {
  id: string; name: string; mode: 'league' | 'roundrobin' | 'cup' | 'swiss' | 'gauntlet'; status: 'active' | 'completed'
  seed: number; createdAt: number; revision: number; season?: number; parentId?: string
  config: CompConfig; entries: Entry[]; stages: Stage[]; waitlist: string[]
  /** League: the regular season is locked. */
  closed?: boolean
  /** Hidden from the lists. Its matches still count. */
  archived?: boolean
  notes: string[]
}
