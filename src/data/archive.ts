import { pointDiffs } from '../domain/pointdiff'
import type { Dataset, Meta, Settings, Asset } from './store'
import type { Cell, Sheet } from './xlsx'
import { attempts, replay, type Dart } from '../domain/match'
import { swissTable } from '../domain/swiss'
import { avg3, collect, doublesHit, first9, legRecords } from '../domain/stats'
import { eloTable, topTable } from '../domain/rating'
import { standings } from '../domain/league'
import { isField } from '../domain/x01'
import type { Competition, Entry, Fixture, MatchDoc, Player, Stage } from '../domain/types'

export const SCHEMA = 1
const LIMIT = 30000, MAX_ROWS = 1_000_000
/** Checksum for damage detection (cyrb53). */
export function checksum(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677) }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(16)
}
const canon = (rows: Cell[][]) => rows.map(r => { const x = r.map(c => c === null || c === undefined ? '' : String(c)); while (x.length && x[x.length - 1] === '') x.pop(); return x.join('\u001f') }).join('\u001e')
const iso = (t?: number) => t === undefined ? '' : new Date(t).toISOString()

export function toSheets(d: Dataset, snapshotId: string, appVersion: string): Sheet[] {
  const chunks: Cell[][] = []
  /** JSON cell; long values move to the AssetChunks sheet. */
  const json = (owner: string, field: string, v: unknown): string => {
    const s = typeof v === 'string' ? v : JSON.stringify(v)
    if (s.length <= LIMIT) return s
    const parts = Math.ceil(s.length / LIMIT), sum = checksum(s)
    for (let i = 0; i < parts; i++) chunks.push([owner, field, i + 1, parts, sum, s.slice(i * LIMIT, (i + 1) * LIMIT)])
    return '@chunks'
  }
  const name = new Map(d.players.map(p => [p.id, p.name]))
  const tables: Sheet[] = []
  const add = (n: string, head: string[], rows: Cell[][]) => tables.push({ name: n, rows: [head, ...rows] })
  add('Players', ['PlayerId', 'PlayerName', 'Brand', 'Model', 'WeightG', 'Active', 'StartElo', 'Shaft', 'Flight', 'Point', 'Flag', 'Notes', 'json'],
    d.players.map(p => [p.id, p.name, p.brand, p.model, p.weightG, p.active, String(p.startElo), p.shaft, p.flight, p.point, p.flag, p.notes?.slice(0, 5000), json(p.id, 'player', p)]))
  add('Competitions', ['id', 'name', 'mode', 'status', 'season', 'createdAt', 'json'], d.comps.map(c => { const { entries: _e, stages: _s, ...head } = c; return [c.id, c.name, c.mode, c.status, c.season, iso(c.createdAt), json(c.id, 'competition', head)] }))
  add('Entries', ['competitionId', 'playerId', 'player', 'seedRank', 'frozenElo', 'division', 'state', 'json'], d.comps.flatMap(c => c.entries.map(e => [c.id, e.id, name.get(e.id), e.seed, String(e.elo), e.division === undefined ? '' : e.division + 1, e.state, JSON.stringify(e)])))
  add('Stages', ['id', 'competitionId', 'type', 'name', 'division', 'json'], d.comps.flatMap(c => c.stages.map(s => { const { fixtures: _f, ...head } = s; return [s.id, c.id, s.type, s.name, s.division === undefined ? '' : s.division + 1, JSON.stringify(head)] })))
  add('Fixtures', ['id', 'stageId', 'round', 'slot', 'playerA', 'playerB', 'legsA', 'legsB', 'state', 'json'], d.comps.flatMap(c => c.stages.flatMap(s => s.fixtures.map(f => [f.id, s.id, f.round, f.slot, f.a && name.get(f.a), f.b && name.get(f.b), f.outcome?.legs[0], f.outcome?.legs[1], f.cancelled ? 'cancelled' : f.outcome?.kind ?? 'open', JSON.stringify(f)]))))
  add('Matches', ['id', 'finalSeq', 'status', 'playerA', 'playerB', 'finishedAt', 'rated', 'dartCount', 'json'], d.matches.map(m => { const { darts, ...head } = m; return [m.id, m.finalSeq, m.status, m.sides[0].name, m.sides[1].name, iso(m.finishedAt), m.rated, darts.length, json(m.id, 'match', head)] }))
  const legs: Cell[][] = [], visits: Cell[][] = [], darts: Cell[][] = []
  for (const m of d.matches) {
    const st = replay(m.rules, m.starter, m.darts), AB = ['A', 'B']
    for (const l of st.legs) {
      legs.push([m.id, l.index + 1, l.set + 1, AB[l.starter], l.winner === undefined ? '' : AB[l.winner]])
      l.visits.forEach((v, vi) => {
        const t = attempts(v, m.rules.out)
        visits.push([m.id, l.index + 1, vi + 1, AB[v.side], v.before, v.after, v.scored, v.darts.length, v.outcome, t.chance && t.known ? t.tries : ''])
        v.darts.forEach((x, i) => darts.push([m.id, x.index + 1, l.index + 1, vi + 1, i + 1, AB[v.side], x.f, x.a, String(x.t), x.o]))
      })
    }
  }
  add('Legs', ['matchId', 'leg', 'set', 'starter', 'winner'], legs)
  add('Visits', ['matchId', 'leg', 'visit', 'side', 'before', 'after', 'scored', 'physicalDarts', 'outcome', 'finishAttempts'], visits)
  add('Darts', ['matchId', 'seq', 'leg', 'visit', 'dart', 'side', 'actualField', 'aimedField', 'timeMs', 'utcOffsetMin'], darts)
  add('Assets', ['id', 'mime', 'data'], d.assets.map(a => [a.id, a.mime, json(a.id, 'asset', a.data)]))
  add('Preferences', ['key', 'json'], [['settings', json('prefs', 'settings', d.settings)]])
  add('AssetChunks', ['ownerId', 'field', 'partNo', 'parts', 'digest', 'text'], chunks)
  const core = tables.slice()

  // Reports for reading in Excel. They are recalculated in the app and ignored on restore.
  const elo = eloTable(d.players, d.matches), stats = collect(d.matches)
  const tops = topTable(d.players, d.matches, d.settings.topWindow).now
  add('Statistics', ['Player', 'Elo', 'TOP', 'TOP ±', 'TOP darts', 'Played', 'Won', 'Lost', 'Legs won', 'Legs lost', '3-dart average', 'First 9 average', 'Doubles hit %', '180s', 'High finish'], d.players.map(p => {
    const a = stats.get(p.id), t = tops.get(p.id)
    return [p.name, elo.rating.get(p.id), t?.value ?? null, t?.margin ?? null, t?.darts ?? 0, a?.played ?? 0, a?.won ?? 0, a?.lost ?? 0, a?.legsW ?? 0, a?.legsL ?? 0, a && avg3(a), a && first9(a), a && doublesHit(a) !== null ? doublesHit(a)! * 100 : null, a?.over[6] ?? 0, a?.highOut || null]
  }))
  add('RatingHistory', ['matchId', 'finalSeq', 'player', 'before', 'expected', 'delta', 'after'], [...elo.history].flatMap(([id, h]) => h.map(x => [x.matchId, x.seq, name.get(id), x.before, x.expected, x.delta, x.after])))
  add('Records', ['Rank', 'Darts', 'Player', 'Opponent', 'Checkout', 'Date'], legRecords(d.matches).map(r => [r.rank, r.darts, name.get(r.playerId), name.get(r.opponentId), r.checkout, iso(r.t)]))
  add('Standings', ['Tournament', 'Table', 'Pos', 'Player', 'P', 'W', 'D', 'L', 'Leg diff', 'Point diff', 'Pts'], d.comps.filter(c => c.mode !== 'gauntlet').flatMap(c => c.stages.filter(s => s.type === 'table' || s.type === 'swiss').flatMap(s => { const gaps = pointDiffs(c, s, d.matches); return (s.type === 'swiss' ? swissTable : standings)(c, s).map(r => [c.name, s.name, r.pos, name.get(r.id), r.p, r.w, r.d, r.l, r.lf - r.la, gaps.get(r.id) ?? 0, r.pts]) })))

  const manifest: Cell[][] = [['key', 'value', 'rows', 'checksum'],
    ['schemaVersion', String(SCHEMA)], ['appVersion', appVersion], ['eloScale', '2'], ['datasetId', d.meta.datasetId], ['snapshotId', snapshotId], ['parentId', d.meta.snapshotId ?? ''], ['revision', String(d.meta.revision)],
    ['ancestors', json('manifest', 'ancestors', [...d.meta.ancestors, ...(d.meta.snapshotId ? [d.meta.snapshotId] : [])].slice(-200))], ['exportedAt', new Date().toISOString()],
    ...core.map((t): Cell[] => ['table:' + t.name, '', t.rows.length - 1, checksum(canon(t.rows))])]
  const split = tables.flatMap(t => t.rows.length <= MAX_ROWS ? [t] : Array.from({ length: Math.ceil((t.rows.length - 1) / MAX_ROWS) }, (_, i) => ({ name: i ? `${t.name}_${i + 1}` : t.name, rows: [t.rows[0], ...t.rows.slice(1 + i * MAX_ROWS, 1 + (i + 1) * MAX_ROWS)] })))
  return [{ name: 'Manifest', rows: manifest }, ...split]
}

export interface Restored { data: Dataset; exportedAt: string; snapshotId: string; ancestors: string[]; lastDart?: number }
/** Checks a workbook completely before anything is replaced. Throws on the first problem. */
export function fromSheets(sheets: Sheet[]): Restored {
  const table = (n: string): Cell[][] => {
    const first = sheets.find(s => s.name === n); if (!first) throw new Error(`Sheet “${n}” is missing.`)
    const rows = [...first.rows]
    for (let i = 2; ; i++) { const more = sheets.find(s => s.name === `${n}_${i}`); if (!more) break; for (const r of more.rows.slice(1)) rows.push(r) }
    return rows
  }
  if (!sheets.some(s => s.name === 'Manifest')) throw new Error('This is not a Dartsscorer backup. Use “Import players” for a list of dart sets.')
  const man = new Map(table('Manifest').map(r => [String(r[0]), r]))
  const val = (k: string) => String(man.get(k)?.[1] ?? '')
  if (Number(val('schemaVersion')) !== SCHEMA) throw new Error(`This backup uses version ${val('schemaVersion')}, which this app cannot read. Update the app first.`)
  const rowsOf = (n: string) => {
    const t = table(n), m = man.get('table:' + n)
    if (!m) throw new Error(`“${n}” is not listed in the manifest.`)
    if (Number(m[2]) !== t.length - 1) throw new Error(`Sheet “${n}” has ${t.length - 1} rows, expected ${m[2]}.`)
    if (String(m[3]) !== checksum(canon(t))) throw new Error(`Sheet “${n}” was changed or damaged.`)
    return t.slice(1)
  }
  const parts = new Map<string, string[]>(), info = new Map<string, [number, string]>()
  for (const r of rowsOf('AssetChunks')) { const k = `${r[0]}/${r[1]}`; const p = parts.get(k) ?? []; p[Number(r[2]) - 1] = String(r[5]); parts.set(k, p); info.set(k, [Number(r[3]), String(r[4])]) }
  const cell = (owner: string, field: string, c: Cell): string => {
    if (c !== '@chunks') return String(c)
    const k = `${owner}/${field}`, p = parts.get(k), i = info.get(k), s = p?.join('')
    if (!p || !i || p.filter(x => x !== undefined).length !== i[0] || checksum(s!) !== i[1]) throw new Error(`Part of “${field}” is missing for ${owner}.`)
    return s!
  }
  const players = rowsOf('Players').map(r => JSON.parse(cell(String(r[0]), 'player', r[12])) as Player)
  const ids = new Set(players.map(p => p.id)); if (ids.size !== players.length) throw new Error('A player ID occurs twice.')
  const comps = rowsOf('Competitions').map(r => ({ ...JSON.parse(cell(String(r[0]), 'competition', r[6])), entries: [], stages: [] }) as Competition), byComp = new Map(comps.map(c => [c.id, c]))
  const known = (id: string | null) => { if (id && !ids.has(id)) throw new Error(`Player ${id} is missing.`) }
  for (const r of rowsOf('Entries')) { const e = JSON.parse(String(r[7])) as Entry; known(e.id); const c = byComp.get(String(r[0])); if (!c) throw new Error('An entry has no tournament.'); c.entries.push(e) }
  const byStage = new Map<string, Stage>()
  for (const r of rowsOf('Stages')) { const s = { ...JSON.parse(String(r[5])), fixtures: [] } as Stage, c = byComp.get(String(r[1])); if (!c) throw new Error('A stage has no tournament.'); c.stages.push(s); byStage.set(s.id, s) }
  for (const r of rowsOf('Fixtures')) { const f = JSON.parse(String(r[9])) as Fixture, s = byStage.get(String(r[1])); if (!s) throw new Error('A fixture has no stage.'); known(f.a); known(f.b); s.fixtures.push(f) }
  const dartsOf = new Map<string, Dart[]>()
  let lastDart: number | undefined
  for (const r of rowsOf('Darts')) {
    const id = String(r[0]), list = dartsOf.get(id) ?? []
    if (Number(r[1]) !== list.length + 1) throw new Error(`Darts of match ${id} are incomplete.`)
    const f = String(r[6]); if (!isField(f)) throw new Error(`Unknown field “${f}”.`)
    list.push({ f, ...(r[7] ? { a: String(r[7]) } : {}), t: Number(r[8]), o: Number(r[9]) }); dartsOf.set(id, list); lastDart = Math.max(lastDart ?? 0, Number(r[8]))
  }
  const visits = new Map<string, Cell[][]>()
  for (const r of rowsOf('Visits')) { const id = String(r[0]); if (!visits.has(id)) visits.set(id, []); visits.get(id)!.push(r) }
  rowsOf('Legs')
  const matches = rowsOf('Matches').map(r => {
    const id = String(r[0]), m = { ...JSON.parse(cell(id, 'match', r[8])), darts: dartsOf.get(id) ?? [] } as MatchDoc
    if (m.darts.length !== Number(r[7])) throw new Error(`Darts of match ${id} are incomplete.`)
    m.sides.forEach(s => known(s.playerId))
    const again = replay(m.rules, m.starter, m.darts).legs.flatMap(l => l.visits), saved = visits.get(id) ?? []
    if (again.length !== saved.length || again.some((v, i) => v.before !== Number(saved[i][4]) || v.after !== Number(saved[i][5]) || v.scored !== Number(saved[i][6]))) throw new Error(`Scores of match ${id} do not match its darts.`)
    return m
  })
  if (matches.filter(m => m.status === 'live').length > 1) throw new Error('More than one match is in progress.')
  const assets = rowsOf('Assets').map((r): Asset => ({ id: String(r[0]), mime: String(r[1]), data: cell(String(r[0]), 'asset', r[2]) }))
  const settings = JSON.parse(cell('prefs', 'settings', rowsOf('Preferences').find(r => r[0] === 'settings')![1])) as Settings
  const ancestors = JSON.parse(cell('manifest', 'ancestors', man.get('ancestors')![1])) as string[]
  const meta: Meta = { datasetId: val('datasetId'), revision: Number(val('revision')), snapshotId: val('snapshotId'), ancestors, backedUpAt: Date.parse(val('exportedAt')), backedUpRevision: Number(val('revision')), ...(val('eloScale') === '2' ? { eloScale: 2 as const } : {}) }
  return { data: { players, comps, matches, assets, settings, meta }, exportedAt: val('exportedAt'), snapshotId: meta.snapshotId!, ancestors, lastDart }
}
