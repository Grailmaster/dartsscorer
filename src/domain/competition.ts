import type { CompConfig, Competition, Entry, Fixture, Outcome, Stage } from './types'
import type { Rules } from './match'
import { circle, standings, tableFixtures } from './league'
import { canDraw, drawRound, lastRound, swissStage, swissTable } from './swiss'
import { cmp, norm, rng, shuffle, uid } from './util'

export interface Seeded { id: string; name: string; elo: number }
export const seedOrder = (list: Seeded[]) => [...list].sort((a, b) => b.elo - a.elo || cmp(norm(a.name), norm(b.name)) || cmp(a.id, b.id))
export const roundName = (left: number) => left === 2 ? 'Final' : left === 4 ? 'Semi-finals' : left === 8 ? 'Quarter-finals' : `Last ${left}`

export function autoField(n: number): number { for (const b of [4, 8, 16, 32]) if (n <= b) return b; return 64 }
/** Standard bracket order: [1,8,4,5,2,7,3,6] for eight. */
export function bracketOrder(size: number): number[] {
  let o = [1, 2]
  for (let b = 4; b <= size; b *= 2) o = o.flatMap(s => [s, b + 1 - s])
  return o
}
const rulesFor = (c: CompConfig, left: number): Rules | undefined => {
  const legs = c.legsByRound?.[left]
  return legs ? { ...c.rules, legsToWin: legs } : undefined
}

export function createCompetition(name: string, mode: Competition['mode'], players: Seeded[], config: CompConfig, seed: number, now: number, divisions?: string[][]): Competition {
  const order = seedOrder(players)
  if (new Set(order.map(p => p.id)).size !== order.length) throw new Error('A dart set can enter only once.')
  const comp: Competition = { id: uid(), name, mode, status: 'active', seed, createdAt: now, revision: 1, config, entries: [], stages: [], waitlist: [], notes: [] }
  const entry = (p: Seeded, division?: number): Entry => ({ id: p.id, seed: order.indexOf(p) + 1, elo: p.elo, division, state: 'active' })
  if (mode === 'league') {
    const D = config.divisions!, n = config.size!
    if (n < 6 || n % 2) throw new Error('League size must be an even number of at least 6.')
    const groups = divisions ?? Array.from({ length: D }, (_, d) => order.slice(d * n, (d + 1) * n).map(p => p.id))
    const missing = D * n - groups.flat().length
    if (missing > 0 && !divisions) throw new Error(`${missing} more players needed.`)
    comp.season = 1
    groups.forEach((g, d) => {
      comp.entries.push(...g.map(id => entry(order.find(p => p.id === id)!, d)))
      comp.stages.push({ id: uid(), type: 'table', name: `League ${d + 1}`, division: d, fixtures: tableFixtures(g, config.schedule!, config.games, seed + d) })
    })
    const inPlay = new Set(groups.flat())
    comp.waitlist = order.filter(p => !inPlay.has(p.id)).map(p => p.id)
  } else if (mode === 'roundrobin') {
    if (order.length < 2) throw new Error('Select at least 2 players.')
    comp.entries = order.map(p => entry(p))
    comp.stages.push({ id: uid(), type: 'table', name: 'Table', fixtures: tableFixtures(order.map(p => p.id), config.schedule === 'double' ? 'double' : 'single', undefined, seed) })
  } else if (mode === 'gauntlet') {
    const tested = order.find(p => p.id === config.tested)
    if (!tested) throw new Error('Choose the set you want to test.')
    if (order.length < 2) throw new Error('Select at least 1 opponent.')
    comp.entries = [tested, ...order.filter(p => p !== tested)].map(p => entry(p))
    const rivals = shuffle(comp.entries.slice(1).map(e => e.id), rng(seed)), times = config.schedule === 'double' ? 2 : 1
    comp.stages.push({ id: uid(), type: 'table', name: 'Matches', fixtures: Array.from({ length: times * rivals.length }, (_, i): Fixture => ({ id: uid(), round: i + 1, slot: 0, a: tested.id, b: rivals[i % rivals.length], starter: ((i + (rivals.length % 2 ? 0 : Math.floor(i / rivals.length))) % 2) as 0 | 1 })) })
  } else if (mode === 'swiss') {
    if (order.length < 4) throw new Error('Select at least 4 players.')
    if (!config.rounds || config.rounds < 1 || config.rounds > order.length - 1) throw new Error(`Choose 1 to ${order.length - 1} rounds.`)
    comp.entries = order.map(p => entry(p))
    comp.stages.push({ id: uid(), type: 'swiss', name: 'Swiss', fixtures: [] })
    addRound(comp)
  } else {
    if (order.length < 4) throw new Error('Select at least 4 players.')
    comp.config = { ...config, field: config.field ?? autoField(order.length) }
    if (comp.config.field! > autoField(order.length)) throw new Error('This main draw is too large for the number of players.')
    comp.entries = order.map(p => entry(p))
    settle(comp)
  }
  return comp
}

/** Adds the next Swiss round. Changes `c`. */
function addRound(c: Competition): Competition {
  const s = swissStage(c)!, { fixtures, draw } = drawRound(c)
  s.fixtures.push(...fixtures); s.draws = [...(s.draws ?? []).filter(d => d.round < draw.round), draw]
  return c
}
/** Draws the next Swiss round once every match so far is decided. */
export function nextRound(c0: Competition): Competition {
  if (!canDraw(c0)) throw new Error('Finish all matches of this round first.')
  return settle(addRound(copy(c0)))
}
export const allFixtures = (c: Competition) => c.stages.flatMap(s => s.fixtures)
const winnerId = (f?: Fixture) => f?.outcome ? (f.outcome.winner === 1 ? f.b : f.a) : null
const loserId = (f?: Fixture) => f?.outcome ? (f.outcome.winner === 1 ? f.a : f.b) : null
export const champion = (c: Competition): string | null => {
  if (c.status !== 'completed' || c.mode === 'gauntlet') return null
  if (c.mode === 'cup') return winnerId(c.stages.find(s => s.type === 'bracket')?.fixtures.at(-1))
  return (c.mode === 'swiss' ? swissTable : standings)(c, c.stages[0])[0]?.id ?? null
}

/** Moves winners forward, adds the next cup round and decides unplayed fixtures. Changes `c`. */
export function settle(c: Competition): Competition {
  const gone = new Set(c.entries.filter(e => e.state === 'withdrawn').map(e => e.id))
  const free = (kind: 'walkover' | 'bye', winner: 0 | 1): Outcome => ({ kind, winner, legs: [0, 0], sets: [0, 0] })
  const walk = (f: Fixture) => { if (!f.outcome && f.a && f.b && (gone.has(f.a) || gone.has(f.b))) f.outcome = free('walkover', gone.has(f.a) ? 1 : 0) }
  if (c.mode === 'cup') {
    const B = c.config.field!, random = rng(c.seed + c.stages.length * 101)
    for (;;) {
      const bracket = c.stages.find(s => s.type === 'bracket')
      if (bracket) {
        const by = new Map(bracket.fixtures.map(f => [f.id, f]))
        for (const f of bracket.fixtures) {
          if (f.srcA) f.a = winnerId(by.get(f.srcA)); if (f.srcB) f.b = winnerId(by.get(f.srcB))
          if (!f.srcA && !f.outcome && (!f.a || !f.b)) f.outcome = free('bye', f.a ? 0 : 1)
          walk(f)
        }
        c.status = bracket.fixtures.at(-1)!.outcome ? 'completed' : 'active'
        return c
      }
      const quals = c.stages.filter(s => s.type === 'qualify')
      quals.forEach(s => s.fixtures.forEach(walk))
      if (quals.some(s => s.fixtures.some(f => !f.outcome))) return c
      const out = new Set(quals.flatMap(s => s.fixtures.map(loserId)))
      const alive = c.entries.filter(e => !out.has(e.id)).sort((x, y) => x.seed - y.seed).map(e => e.id)
      if (alive.length > B) {
        const m = Math.min(alive.length - B, Math.floor(alive.length / 2)), low = alive.slice(-2 * m)
        c.stages.push({ id: uid(), type: 'qualify', name: quals.length || alive.length - m > B ? `Qualifying round ${quals.length + 1}` : 'Qualifying', fixtures: Array.from({ length: m }, (_, i) => ({ id: uid(), round: quals.length + 1, slot: i, a: low[i], b: low[2 * m - 1 - i], starter: random() < 0.5 ? 0 : 1, rules: rulesFor(c.config, 0) })) })
        continue
      }
      const seat = bracketOrder(B).map(s => alive[s - 1] ?? null), fx: Fixture[] = []
      let prev: Fixture[] = []
      for (let left = B, r = 1; left >= 2; left /= 2, r++) {
        const row: Fixture[] = Array.from({ length: left / 2 }, (_, i) => ({
          id: uid(), round: r, slot: i, a: r === 1 ? seat[2 * i] : null, b: r === 1 ? seat[2 * i + 1] : null,
          ...(r > 1 ? { srcA: prev[2 * i].id, srcB: prev[2 * i + 1].id } : {}), starter: random() < 0.5 ? 0 : 1, rules: rulesFor(c.config, left),
        }))
        fx.push(...row); prev = row
      }
      c.stages.push({ id: uid(), type: 'bracket', name: 'Main draw', fixtures: fx })
    }
  }
  if (c.mode === 'swiss') {
    const s = swissStage(c)!
    // If both sets have left, nobody gets the point.
    for (const f of s.fixtures) if (!f.outcome && f.a && f.b) { if (gone.has(f.a) && gone.has(f.b)) f.cancelled = true; else walk(f) }
    const open = s.fixtures.some(f => !f.outcome && !f.cancelled)
    c.status = !open && (lastRound(s) >= c.config.rounds! || c.entries.length - gone.size < 2) ? 'completed' : 'active'
    return c
  }
  for (const s of c.stages) for (const f of s.fixtures) {
    if (s.type === 'playoff') walk(f)
    else if (!f.outcome) f.cancelled = !!(f.a && f.b && (gone.has(f.a) || gone.has(f.b)))
  }
  const open = allFixtures(c).some(f => !f.outcome && !f.cancelled)
  if (c.mode === 'roundrobin' || c.mode === 'gauntlet') c.status = open ? 'active' : 'completed'
  if (c.mode === 'league') c.status = c.closed && !open ? 'completed' : 'active'
  return c
}

const copy = (c: Competition) => { const n = structuredClone(c); n.revision++; return n }
export const findFixture = (c: Competition, id: string) => allFixtures(c).find(f => f.id === id)

/** Fixtures that depend on the winner of this one, directly or through later rounds. */
export function dependants(c: Competition, fixtureId: string): Fixture[] {
  const stage = c.stages.find(s => s.fixtures.some(f => f.id === fixtureId))
  if (!stage) return []
  if (stage.type === 'qualify') return c.stages.slice(c.stages.indexOf(stage) + 1).flatMap(s => s.fixtures)
  if (stage.type === 'swiss') { const { round } = stage.fixtures.find(f => f.id === fixtureId)!; return stage.fixtures.filter(f => f.round > round) }
  if (stage.type === 'table') return c.stages.filter(s => s.type === 'playoff').flatMap(s => s.fixtures)
  const hit = new Set([fixtureId])
  return stage.fixtures.filter(f => (f.srcA && hit.has(f.srcA)) || (f.srcB && hit.has(f.srcB)) ? (hit.add(f.id), true) : false)
}
/** Records, replaces (or with null removes) a result. Returns the matches that became invalid. */
export function setResult(c0: Competition, fixtureId: string, matchId: string | undefined, outcome: Outcome | null): { comp: Competition; archived: string[] } {
  const c = copy(c0), f = findFixture(c, fixtureId)
  if (!f) throw new Error('Fixture not found.')
  const before = winnerId(f), was = f.outcome?.winner, had = !!f.outcome
  const stage = c.stages.find(s => s.fixtures.includes(f))!
  const later = had ? dependants(c, fixtureId) : []
  if (outcome) { f.outcome = outcome; f.matchId = matchId } else { delete f.outcome; delete f.matchId }
  const archived: string[] = []
  const changed = had && (stage.type === 'table' ? later.length > 0 : stage.type === 'swiss' ? later.length > 0 && f.outcome?.winner !== was : winnerId(f) !== before)
  if (changed) {
    for (const x of later) if (x.matchId) archived.push(x.matchId)
    if (stage.type === 'qualify') c.stages = c.stages.slice(0, c.stages.indexOf(stage) + 1)
    else if (stage.type === 'swiss') { stage.fixtures = stage.fixtures.filter(x => x.round <= f.round); stage.draws = stage.draws?.filter(d => d.round <= f.round) }
    else if (stage.type === 'table') { c.stages = c.stages.filter(s => s.type !== 'playoff'); c.closed = false }
    else for (const x of later) { delete x.outcome; delete x.matchId; if (x.srcA) x.a = null; if (x.srcB) x.b = null }
    c.notes.push(`Result corrected; ${archived.length} later match${archived.length === 1 ? '' : 'es'} archived.`)
  }
  return { comp: settle(c), archived }
}

export function withdraw(c0: Competition, playerId: string): Competition {
  const c = copy(c0)
  c.waitlist = c.waitlist.filter(x => x !== playerId)
  const e = c.entries.find(e => e.id === playerId)
  if (e) e.state = 'withdrawn'
  return settle(c)
}

export interface EntryOption { kind: 'redraw' | 'expand' | 'bye' | 'waitlist'; label: string; detail: string; division?: number; fixtureId?: string }
/** Ways in which a new set can join, limited to those that can be carried out. */
export function entryOptions(c: Competition): EntryOption[] {
  const out: EntryOption[] = [], fx = allFixtures(c)
  // More opponents make the estimate better, also after the last match.
  if (c.mode === 'gauntlet') return c.entries[0].state === 'active' ? [{ kind: 'expand', label: 'Add as opponent', detail: 'Adds its matches at the end.' }] : out
  if (c.status === 'completed') return out
  const started = fx.some(f => f.matchId)
  if (c.mode === 'cup') {
    if (!started) out.push({ kind: 'redraw', label: 'Join now', detail: 'Nothing has been played, so the draw is made again.' })
    else {
      const br = c.stages.find(s => s.type === 'bracket')
      const bye = br?.fixtures.find(f => f.outcome?.kind === 'bye' && !br.fixtures.some(g => (g.srcA === f.id || g.srcB === f.id) && g.matchId))
      if (bye) out.push({ kind: 'bye', label: 'Take a free place', detail: 'Plays the set that had a bye in the first round.', fixtureId: bye.id })
    }
    out.push({ kind: 'waitlist', label: 'Waiting list', detail: 'Does not play in this cup.' })
    return out
  }
  if (c.mode === 'swiss') {
    if (!started) out.push({ kind: 'redraw', label: 'Join now', detail: 'Nothing has been played, so round 1 is drawn again.' })
    else if (lastRound(swissStage(c)!) < c.config.rounds!) out.push({ kind: 'expand', label: 'Join from the next round', detail: 'Starts with no points. Pairings already drawn stay as they are.' })
    return out
  }
  if (c.mode === 'roundrobin') { out.push({ kind: 'expand', label: 'Join now', detail: 'Adds matches against every set. Results so far stay as they are.' }); return out }
  out.push({ kind: 'waitlist', label: 'Next season', detail: 'Goes on the waiting list for the lowest league.' })
  if (!c.closed && c.config.schedule !== 'games') c.stages.filter(s => s.type === 'table').reverse().forEach(s =>
    out.push({ kind: 'expand', label: `Join ${s.name} now`, detail: 'Adds matches against every set in that league.', division: s.division }))
  return out
}
export function addEntry(c0: Competition, p: Seeded, o: EntryOption): Competition {
  if (c0.entries.some(e => e.id === p.id)) throw new Error('This set is already in the tournament.')
  const c = copy(c0), seed = Math.max(...c.entries.map(e => e.seed)) + 1
  if (o.kind === 'waitlist') { if (!c.waitlist.includes(p.id)) c.waitlist.push(p.id); return c }
  c.waitlist = c.waitlist.filter(x => x !== p.id)
  if (o.kind === 'redraw') {
    const all: Seeded[] = [...c.entries.filter(e => e.state === 'active').map(e => ({ id: e.id, name: '', elo: e.elo })), p].sort((a, b) => b.elo - a.elo)
    c.entries = all.map((x, i) => ({ id: x.id, seed: i + 1, elo: x.elo, state: 'active' })); c.stages = []
    if (c.mode === 'swiss') { c.stages.push({ id: uid(), type: 'swiss', name: 'Swiss', fixtures: [] }); return settle(addRound(c)) }
    c.config.field = Math.max(c.config.field!, Math.min(64, autoField(all.length)))
    return settle(c)
  }
  c.entries.push({ id: p.id, seed, elo: p.elo, state: 'active', division: o.division })
  if (o.kind === 'bye') {
    const f = findFixture(c, o.fixtureId!)!
    delete f.outcome; if (!f.a) f.a = p.id; else f.b = p.id
    const br = c.stages.find(s => s.type === 'bracket')!
    for (const g of br.fixtures) { if (g.srcA === f.id) g.a = null; if (g.srcB === f.id) g.b = null }
    return settle(c)
  }
  if (c.mode === 'swiss') return settle(c)
  const s = c.stages.find(s => s.type === 'table' && s.division === o.division)!
  const rivals = c.entries.filter(e => e.id !== p.id && e.state === 'active' && e.division === o.division)
  const times = c.config.schedule === 'double' ? 2 : 1, base = Math.max(0, ...s.fixtures.map(f => f.round))
  if (c.mode === 'gauntlet') {
    for (let t = 1; t <= times; t++) s.fixtures.push({ id: uid(), round: base + t, slot: 0, a: c.config.tested!, b: p.id, starter: ((base + t + 1) % 2) as 0 | 1 })
    return settle(c)
  }
  for (let t = 0; t < times; t++) rivals.forEach((r, i) => s.fixtures.push({ id: uid(), round: base + 1 + t * rivals.length + i, slot: 0, a: p.id, b: r.id, starter: ((i + t) % 2) as 0 | 1 }))
  return settle(c)
}

/** Locks the league tables and creates one play-off for each boundary. */
export function closeSeason(c0: Competition): Competition {
  const c = copy(c0)
  if (allFixtures(c).some(f => !f.outcome && !f.cancelled)) throw new Error('Some league matches are still open.')
  c.closed = true
  const tables = c.stages.filter(s => s.type === 'table'), random = rng(c.seed + 77)
  const rows = tables.map(s => standings(c, s))
  for (let d = 0; d < tables.length - 1; d++) c.stages.push({
    id: uid(), type: 'playoff', name: `League ${d + 1} / League ${d + 2} play-off`,
    fixtures: [{ id: uid(), round: 1, slot: 0, a: rows[d].at(-3)!.id, b: rows[d + 1][2].id, starter: random() < 0.5 ? 0 : 1, rules: c.config.playoffRules }],
  })
  return settle(c)
}
export interface NextSeason { divisions: string[][]; waitlist: string[]; up: string[]; down: string[]; vacancies: number; filled: string[] }
export function nextSeason(c: Competition, isActive: (id: string) => boolean): NextSeason {
  if (c.status !== 'completed') throw new Error('Finish all matches and play-offs first.')
  const tables = c.stages.filter(s => s.type === 'table').map(s => standings(c, s).map(r => r.id))
  const size = c.config.size!, up: string[] = [], down: string[] = [], div = tables.map(t => [...t])
  const move = (id: string, from: number, to: number) => { div[from] = div[from].filter(x => x !== id); div[to].push(id); (to < from ? up : down).push(id) }
  c.stages.filter(s => s.type === 'playoff').forEach((s, d) => {
    tables[d + 1].slice(0, 2).forEach(id => move(id, d + 1, d)); tables[d].slice(-2).forEach(id => move(id, d, d + 1))
    const f = s.fixtures[0]
    if (winnerId(f) === f.b) { move(f.b!, d + 1, d); move(f.a!, d, d + 1) }
  })
  const gone = new Set(c.entries.filter(e => e.state === 'withdrawn').map(e => e.id)), ok = (id: string) => !gone.has(id) && isActive(id)
  const next = div.map(l => l.filter(ok)), waitlist = c.waitlist.filter(isActive), filled: string[] = [], crossed = new Set([...up, ...down])
  for (let d = 0; d < next.length; d++) while (next[d].length < size) {
    const pick = d + 1 < next.length ? tables[d + 1].find(id => next[d + 1].includes(id) && !crossed.has(id)) : waitlist.shift()
    if (!pick) break
    if (d + 1 < next.length) next[d + 1] = next[d + 1].filter(x => x !== pick)
    next[d].push(pick); crossed.add(pick); filled.push(pick)
  }
  // A league that grew during the season keeps its size only if the numbers still fit.
  for (let d = 0; d < next.length; d++) while (next[d].length > size) {
    const last = [...tables[d]].reverse().find(id => next[d].includes(id) && !crossed.has(id)) ?? next[d].at(-1)!
    next[d] = next[d].filter(x => x !== last); crossed.add(last); if (d + 1 < next.length) next[d + 1].push(last); else waitlist.unshift(last)
  }
  return { divisions: next, waitlist, up: up.filter(ok), down: down.filter(ok), filled, vacancies: next.reduce((n, l) => n + size - l.length, 0) }
}

/** Rough size of a competition before it is created. */
export function plannedMatches(mode: Competition['mode'], n: number, cfg: CompConfig): number {
  if (mode === 'cup') return Math.max(0, n - 1)
  if (mode === 'gauntlet') return Math.max(0, n - 1) * (cfg.schedule === 'double' ? 2 : 1)
  if (mode === 'swiss') return Math.floor(n / 2) * (cfg.rounds ?? 0)
  const perTable = (k: number) => {
    const rounds = circle(Array.from({ length: k }, (_, i) => String(i))), full = rounds.flat().length
    return cfg.schedule === 'double' ? 2 * full : cfg.schedule === 'games' ? (k * Math.min(cfg.games ?? 0, 2 * (k - 1))) / 2 : full
  }
  return mode === 'league' ? cfg.divisions! * perTable(cfg.size!) : n > 1 ? perTable(n) : 0
}
export const stageOf = (c: Competition, fixtureId: string): Stage | undefined => c.stages.find(s => s.fixtures.some(f => f.id === fixtureId))
export const fixtureTitle = (c: Competition, f: Fixture): string => {
  const s = stageOf(c, f.id)!
  if (s.type === 'bracket') return roundName(c.config.field! / 2 ** (f.round - 1))
  if (c.mode === 'gauntlet') return `Match ${f.round}`
  if (s.type === 'swiss') return `Round ${f.round}`
  return s.type === 'table' ? `${c.mode === 'league' ? s.name + ' · ' : ''}Round ${f.round}` : s.name
}
