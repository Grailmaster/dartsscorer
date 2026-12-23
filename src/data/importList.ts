import type { Cell, Sheet } from './xlsx'
import type { Legacy, Player } from '../domain/types'
import { eloFromRanks } from '../domain/rating'
import { norm, uid } from '../domain/util'

export const TARGETS = {
  name: 'Player name', id: 'Player ID', brand: 'Brand', model: 'Model', weightG: 'Weight (g)', active: 'Active', startElo: 'Start Elo', seedRank: 'Seed rank',
  first9: 'First 9 average', average: '3-dart average', score: 'Own rating', shaft: 'Shaft', flight: 'Flight', point: 'Point', tungsten: 'Tungsten', lengthMm: 'Length (mm)', diameterMm: 'Diameter (mm)',
  year: 'Year', price: 'Price', flag: 'Flag', notes: 'Notes', darts: 'Darts thrown', n180: '180s', treble: 'Treble rate', hit2019: '20/19 rate',
} as const
export type Target = keyof typeof TARGETS
const WORDS: Record<Target, string[]> = {
  name: ['playername', 'player', 'dartset', 'spieler', 'spielername'], id: ['playerid'], brand: ['brand', 'company', 'firma', 'marke', 'manufacturer'], model: ['model', 'modell', 'name'],
  weightG: ['weightg', 'weight', 'grams', 'gewicht', 'gramm'], active: ['active', 'aktiv'], startElo: ['startelo', 'elo'], seedRank: ['seedrank', 'seed'],
  first9: ['first9avg', 'first9', 'first9average'], average: ['average', 'avg', '3da', '3dartaverage'], score: ['greatness', 'rating', 'score'], shaft: ['shaft', 'shafts'], flight: ['flight', 'flights'], point: ['point', 'points', 'tips'],
  tungsten: ['tungsten', 'wolfram'], lengthMm: ['mm', 'length', 'lengthmm', 'länge'], diameterMm: ['thickness', 'diameter', 'diametermm'], year: ['year', 'jahr'], price: ['price', 'preis'], flag: ['flag', 'flagge', 'country'],
  notes: ['notes', 'comment', 'notizen', 'kommentar'], darts: ['thrown', 'dartsthrown'], n180: ['180s', '180'], treble: ['triplerate', 'treblerate'], hit2019: ['2019rate', '20/19rate', '2019hitrate'],
}
const key = (c: Cell) => String(c ?? '').toLowerCase().replace(/[^a-z0-9äöü]/g, '')
export interface Mapping { sheet: number; header: number; cols: Partial<Record<Target, number>> }
export function guess(sheets: Sheet[]): Mapping {
  let best: Mapping = { sheet: 0, header: 0, cols: {} }, bestScore = -1
  sheets.forEach((s, sheet) => s.rows.slice(0, 10).forEach((row, header) => {
    const cols = guessCols(row)
    if (cols.name === undefined) return
    const score = Object.keys(cols).length * 10000 + s.rows.length
    if (score > bestScore) { best = { sheet, header, cols }; bestScore = score }
  }))
  return best
}
export function guessCols(row: Cell[]): Mapping['cols'] {
  const keys = row.map(key), cols: Mapping['cols'] = {}
  for (const t of Object.keys(WORDS) as Target[]) for (const w of WORDS[t]) { const i = keys.indexOf(key(w)); if (i >= 0 && !Object.values(cols).includes(i)) { cols[t] = i; break } }
  if (cols.name === undefined && cols.model !== undefined) { cols.name = cols.model; delete cols.model }
  return cols
}
export type RankBy = 'seedRank' | 'score' | 'first9' | 'average' | 'none'
export interface Row { line: number; name: string; status: 'new' | 'update' | 'error'; message?: string; player?: Player }
const text = (c: Cell) => c === null || c === undefined ? undefined : String(c).trim() || undefined
const number = (c: Cell) => {
  if (typeof c === 'number') return Number.isFinite(c) ? c : undefined
  if (typeof c !== 'string') return undefined
  const s = c.trim(), n = Number(/^-?\d{1,3}(\.\d{3})*,\d+$|^-?\d+,\d+$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s)
  return s && Number.isFinite(n) ? n : undefined
}
const flagOf = (c: Cell): boolean | null | undefined => {
  if (typeof c === 'boolean') return c
  const k = key(c); return k === '' ? undefined : ['true', 'yes', 'ja', '1', 'y', 'active', 'aktiv'].includes(k) ? true : ['false', 'no', 'nein', '0', 'n', 'inactive', 'inaktiv'].includes(k) ? false : null
}
/** Prepares an import without saving. Existing sets keep their Elo and status. */
export function plan(sheet: Sheet, map: Mapping, rankBy: RankBy, existing: Player[], now: number): Row[] {
  const get = (r: Cell[], t: Target) => map.cols[t] === undefined ? null : r[map.cols[t]!]
  const body = sheet.rows.map((r, i) => ({ r, line: i + 1 })).slice(map.header + 1).filter(x => (['name', 'brand', 'model'] as const).some(t => text(get(x.r, t))))
  const rankValue = (r: Cell[]) => rankBy === 'none' ? undefined : (v => (v !== undefined && v > 0 ? v : undefined))(number(get(r, rankBy)))
  const valid = body.filter(x => text(get(x.r, 'name')) && rankValue(x.r) !== undefined)
  const elo = eloFromRanks(valid.map(x => rankValue(x.r)!), rankBy !== 'seedRank'), estimate = new Map(valid.map((x, i) => [x.line, elo[i]]))
  const byId = new Map(existing.map(p => [p.id, p])), byName = new Map(existing.map(p => [norm(p.name), p])), seen = new Map<string, number>()
  const day = new Date(now).toISOString().slice(0, 10)
  return body.map(({ r, line }): Row => {
    const name = text(get(r, 'name')), bad = (message: string): Row => ({ line, name: name ?? '—', status: 'error', message: `${sheet.name}, row ${line}: ${message}` })
    if (!name) return bad(`no player name${text(get(r, 'model')) ? ` (${text(get(r, 'model'))})` : ''}`)
    if (name.length > 60) return bad('name is longer than 60 characters')
    if (seen.has(norm(name))) return bad(`same name as row ${seen.get(norm(name))}`)
    seen.set(norm(name), line)
    const active = flagOf(get(r, 'active')); if (active === null) return bad('Active must be yes or no')
    const given = number(get(r, 'startElo'))
    const id = text(get(r, 'id')), old = (id && byId.get(id)) || byName.get(norm(name))
    if (id && byId.get(id) && byName.get(norm(name)) && byName.get(norm(name))!.id !== id) return bad('this name belongs to another player ID')
    const pct = (n?: number) => n === undefined ? undefined : n <= 1 ? Math.round(n * 1000) / 10 : n
    const details = {
      brand: text(get(r, 'brand')), model: text(get(r, 'model')), weightG: number(get(r, 'weightG')), tungsten: pct(number(get(r, 'tungsten'))), lengthMm: number(get(r, 'lengthMm')), diameterMm: number(get(r, 'diameterMm')),
      year: number(get(r, 'year')), price: number(get(r, 'price')), flag: text(get(r, 'flag')), shaft: text(get(r, 'shaft')), flight: text(get(r, 'flight')), point: text(get(r, 'point')), notes: text(get(r, 'notes')),
    }
    const known = Object.fromEntries(Object.entries(details).filter(([, v]) => v !== undefined))
    const legacy: Legacy = Object.fromEntries((['first9', 'average', 'darts', 'n180', 'treble', 'hit2019', 'score'] as const).map(k => [k, number(get(r, k))] as const).filter(([, v]) => v !== undefined))
    const withLegacy = Object.keys(legacy).length ? { legacy } : {}
    if (old) return { line, name, status: 'update', player: { ...old, name, ...known, ...withLegacy } }
    const start = given && given > 0 ? given : estimate.get(line) ?? 1500
    return {
      line, name, status: 'new', message: given && (given < 500 || given > 2500) ? 'Unusual start Elo' : undefined,
      player: {
        id: id ?? uid(), name, active: active ?? true, startElo: start, eloSource: given ? 'entered' : 'estimated', ...known, ...withLegacy, createdAt: now,
        setups: [{ version: 1, validFrom: day, model: details.model, weightG: details.weightG, shaft: details.shaft, flight: details.flight, point: details.point }],
      },
    }
  })
}
export const TEMPLATE: Sheet = { name: 'Players', rows: [['PlayerName', 'Brand', 'Model', 'WeightG', 'Flag', 'Active', 'StartElo', 'SeedRank'], ['Falcon 23g', 'Harrows', 'Falcon', 23, 'GB', true, 1530, 1], ['Nova 24g', 'Target', 'Nova', 24, 'DE', true, null, 2], ['Orion 22g', 'Caliburn', 'Orion', 22, 'NL', false, null, 3]] }
