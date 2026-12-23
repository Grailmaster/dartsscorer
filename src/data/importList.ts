import type { Cell, Sheet } from './xlsx'
import type { Legacy, Player } from '../domain/types'
import { eloFromRanks } from '../domain/rating'
import { norm, uid } from '../domain/util'

export const TARGETS = {
  name: 'Player name', id: 'Player ID', brand: 'Brand', model: 'Model', weightG: 'Weight (g)', active: 'Active', startElo: 'Start Elo', seedRank: 'Seed rank',
  first9: 'First 9 average', average: '3-dart average', score: 'Own rating', shaft: 'Shaft', flight: 'Flight', point: 'Point', tungsten: 'Tungsten', lengthMm: 'Length (mm)', diameterMm: 'Diameter (mm)',
  year: 'Year', price: 'Price', flag: 'Flag', notes: 'Notes', darts: 'Darts thrown', n180: '180s', treble: 'Treble rate', hit2019: '20/19 rate', ones: 'Darts in 1', fives: 'Darts in 5', fewest: 'Fewest darts in a leg', league: 'League', settled: 'Set-up settled',
} as const
export type Target = keyof typeof TARGETS
const WORDS: Record<Target, string[]> = {
  name: ['playername', 'player', 'dartset', 'spieler', 'spielername'], id: ['playerid'], brand: ['brand', 'company', 'firma', 'marke', 'manufacturer'], model: ['model', 'modell', 'name'],
  weightG: ['weightg', 'weight', 'grams', 'gewicht', 'gramm'], active: ['active', 'aktiv'], startElo: ['startelo', 'elo'], seedRank: ['seedrank', 'seed'],
  first9: ['first9avg', 'first9', 'first9average'], average: ['average', 'avg', '3da', '3dartaverage'], score: ['greatness', 'rating', 'score'], shaft: ['shaft', 'shafts'], flight: ['flight', 'flights'], point: ['point', 'points', 'tips'],
  tungsten: ['tungsten', 'wolfram'], lengthMm: ['mm', 'length', 'lengthmm', 'länge'], diameterMm: ['thickness', 'diameter', 'diametermm'], year: ['year', 'jahr'], price: ['price', 'preis'], flag: ['flag', 'flagge', 'country'],
  notes: ['notes', 'comment', 'notizen', 'kommentar'], darts: ['thrown', 'dartsthrown'], n180: ['180s', '180'], treble: ['triplerate', 'treblerate'], hit2019: ['2019rate', '20/19rate', '2019hitrate'],
  ones: ['no1', 'ones'], fives: ['no5', 'fives'], fewest: ['min', 'fewestdarts', 'bestleg'], league: ['liga', 'league', 'division'], settled: ['perfectsetup'],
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
export type RankBy = 'combined' | 'seedRank' | 'score' | 'first9' | 'average' | 'none'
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
/**
 * First 9 average and the share of darts in 1, weighted almost equally. In past season tables the two together
 * followed leg difference better than either alone; treble, 20/19 and 5 rates added nothing on top.
 * Few darts say little, so such a set is pulled towards the average: 600 darts count half.
 */
function combined(rows: { first9?: number; ones?: number; darts?: number }[]): (number | undefined)[] {
  const z = (k: 'first9' | 'ones') => {
    const v = rows.map(r => r[k]).filter(x => x !== undefined && x > 0) as number[], mean = v.reduce((a, b) => a + b, 0) / v.length
    const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length) || 1
    return (x?: number) => x !== undefined && x > 0 ? (x - mean) / sd : 0
  }
  const f = z('first9'), o = z('ones')
  return rows.map(r => r.first9 !== undefined && r.first9 > 0 ? (0.53 * f(r.first9) - 0.47 * o(r.ones)) * (r.darts === undefined ? 1 : r.darts / (r.darts + 600)) : undefined)
}
/** Prepares an import without saving. Existing sets keep their status, and their Elo once they have played (`played`). */
export function plan(sheet: Sheet, map: Mapping, rankBy: RankBy, existing: Player[], now: number, played: Set<string> = new Set()): Row[] {
  const get = (r: Cell[], t: Target) => map.cols[t] === undefined ? null : r[map.cols[t]!]
  const body = sheet.rows.map((r, i) => ({ r, line: i + 1 })).slice(map.header + 1).filter(x => (['name', 'brand', 'model'] as const).some(t => text(get(x.r, t))))
  const mix = rankBy === 'combined' ? combined(body.map(x => ({ first9: number(get(x.r, 'first9')), ones: number(get(x.r, 'ones')), darts: number(get(x.r, 'darts')) }))) : [], mixed = new Map(body.map((x, i) => [x.r, mix[i]]))
  const rankValue = (r: Cell[]) => rankBy === 'none' ? undefined : rankBy === 'combined' ? mixed.get(r) : (v => (v !== undefined && v > 0 ? v : undefined))(number(get(r, rankBy)))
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
    const legacy: Legacy = Object.fromEntries([
      ...(['first9', 'average', 'darts', 'n180', 'treble', 'hit2019', 'score', 'ones', 'fives', 'fewest'] as const).map(k => [k, number(get(r, k))] as const),
      ...(['league', 'settled'] as const).map(k => [k, (v => v && !['0', 'na', 'n/a', 'tbd', '-'].includes(v.toLowerCase()) ? v : undefined)(text(get(r, k)))] as const),
    ].filter(([k, v]) => v !== undefined && !(v === 0 && (k === 'first9' || k === 'average' || k === 'score'))))
    const withLegacy = Object.keys(legacy).length ? { legacy } : {}
    const start = given && given > 0 ? given : estimate.get(line) ?? 1500
    if (old) {
      const restart = old.eloSource === 'estimated' && !played.has(old.id) && (given || estimate.has(line)) ? { startElo: start, eloSource: given ? 'entered' as const : 'estimated' as const } : {}
      return { line, name, status: 'update', player: { ...old, name, ...known, ...withLegacy, ...restart } }
    }
    return {
      line, name, status: 'new', message: given && (given < 500 || given > 2500) ? 'Unusual start Elo' : undefined,
      player: {
        id: id ?? uid(), name, active: active ?? true, startElo: start, eloSource: given ? 'entered' : 'estimated', ...known, ...withLegacy, createdAt: now,
        setups: [{ version: 1, validFrom: day, model: details.model, weightG: details.weightG, shaft: details.shaft, flight: details.flight, point: details.point }],
      },
    }
  })
}
/** Columns with a heading that the import does not use. */
export const unused = (sheet: Sheet, map: Mapping) => {
  const row = sheet.rows[map.header] ?? [], used = Object.values(map.cols).map(i => key(row[i]))
  return [...new Set(row.flatMap(c => text(c) && !used.includes(key(c)) ? [text(c)!] : []))]
}
/** Every imported value of one row, ready to show. */
export function imported(p: Player): [string, string][] {
  const l = p.legacy ?? {}, n = (v?: number, unit = '', digits = 2) => v === undefined ? '' : v.toLocaleString('en-GB', { maximumFractionDigits: digits }) + unit
  return ([
    ['Brand', p.brand], ['Model', p.model], ['Weight', n(p.weightG, ' g')], ['Tungsten', n(p.tungsten, '%')], ['Length', n(p.lengthMm, ' mm')], ['Diameter', n(p.diameterMm, ' mm')], ['Year', p.year === undefined ? '' : String(p.year)], ['Price', p.price === undefined ? '' : '€' + n(p.price)],
    ['Shaft', p.shaft], ['Flight', p.flight], ['Point', p.point], ['Notes', p.notes], ...legacyFacts(l),
  ] as [string, string | undefined][]).filter((x): x is [string, string] => !!x[1])
}
export function legacyFacts(l: Legacy): [string, string][] {
  const n = (v?: number, unit = '', digits = 1) => v === undefined ? '' : v.toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits }) + unit
  return ([['First 9', n(l.first9)], ['Average', n(l.average)], ['Treble rate', n(l.treble, '%')], ['20/19 rate', n(l.hit2019, '%')], ['Darts in 1', n(l.ones, '%')], ['Darts in 5', n(l.fives, '%')], ['Darts thrown', n(l.darts, '', 0)], ['180s', n(l.n180, '', 0)],
    ['Fewest darts', n(l.fewest, '', 0)], ['Own rating', n(l.score)], ['League', l.league ?? ''], ['Set-up settled', l.settled ?? '']] as [string, string][]).filter(([, v]) => v)
}
export const TEMPLATE: Sheet = { name: 'Players', rows: [['PlayerName', 'Brand', 'Model', 'WeightG', 'Flag', 'Active', 'StartElo', 'SeedRank'], ['Falcon 23g', 'Harrows', 'Falcon', 23, 'GB', true, 1530, 1], ['Nova 24g', 'Target', 'Nova', 24, 'DE', true, null, 2], ['Orion 22g', 'Caliburn', 'Orion', 22, 'NL', false, null, 3]] }
