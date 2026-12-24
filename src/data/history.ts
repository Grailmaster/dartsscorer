import type { Cell, Sheet } from './xlsx'
import type { Row } from './importList'
import type { Legacy, OldCup, Player } from '../domain/types'
import { norm } from '../domain/util'

export interface History { results: number; legs: number; titles: number; /** Names and results that could not be read. */ missed: string[] }
const text = (c: Cell) => c === null || c === undefined ? '' : String(c).trim()
const found = <T,>(m: Map<string, T | null>, k: string, v: T) => m.set(k, m.has(k) ? null : v)

/** Reads best legs and season winners (sheet "Winners") and cup results (sheets "Season N") for the sets of an import. Nothing is saved here. */
export function addHistory(sheets: Sheet[], rows: Row[], existing: Player[]): { rows: Row[]; history: History } {
  const players = new Map(existing.map(p => [p.id, p])); for (const r of rows) if (r.player) players.set(r.player.id, r.player)
  const names = new Map<string, Player | null>(), models = new Map<string, Player | null>()
  for (const p of players.values()) { found(names, norm(p.name), p); if (p.model) found(models, norm(p.model), p) }
  const h: History = { results: 0, legs: 0, titles: 0, missed: [] }, add = new Map<string, Pick<Legacy, 'legs' | 'cup' | 'titles'>>()
  const find = (c: Cell, where: string) => { const k = norm(text(c)), p = names.get(k) ?? models.get(k); if (!p) h.missed.push(`${text(c)} (${where})`); return p }
  const part = (p: Player) => { const x = add.get(p.id) ?? {}; add.set(p.id, x); return x }
  let winners = false, cups = false
  for (const s of sheets) {
    const head = (s.rows[0] ?? []).map(c => norm(text(c))), at = (...w: string[]) => head.findIndex(c => w.includes(c))
    const season = at('season'), first = at('winners', 'winner')
    if (season >= 0 && first >= 0) {
      winners = true
      const places = [[first, 1], [at('runner-up', 'runner up'), 2], [at('3rd', 'third'), 3], [at('pokal', 'cup'), 'cup']] as const
      for (const r of s.rows.slice(1)) {
        for (const [i, place] of places) if (i >= 0 && text(r[i]) && typeof r[season] === 'number') { const p = find(r[i], s.name); if (p) { const x = part(p); (x.titles ??= []).push({ season: r[season], place }); h.titles++ } }
        // Columns headed with a number of darts list the sets that won a leg with it, in no particular order.
        head.forEach((c, i) => { const darts = Number(c); if (/^\d+$/.test(c) && darts >= 9 && text(r[i])) { const p = find(r[i], s.name); if (p) { const x = part(p); (x.legs ??= []).push(darts); h.legs++ } } })
      }
    }
    const n = /^season (\d+)$/i.exec(s.name.trim()), a = at('player a'), b = at('player b'), score = at('result')
    if (!n || a < 1 || b < 0 || score < 0) continue
    cups = true
    let stage = ''
    for (const r of s.rows.slice(1)) {
      if (!text(r[a - 1]) && /^(last \d+|quarterfinal|semifinal|final)$/i.test(text(r[a]))) stage = text(r[a])
      const m = /^(\d+)\s*[:-]\s*(\d+)$/.exec(text(r[score]))
      if (!m || !text(r[a]) || !text(r[b])) continue
      const x = find(r[a], s.name), y = find(r[b], s.name), legs: [number, number] = [+m[1], +m[2]], round = stage || text(r[a - 1])
      if (!x || !y || x === y) continue
      for (const [me, rival, l] of [[x, y, legs], [y, x, [legs[1], legs[0]]]] as [Player, Player, OldCup['legs']][]) (part(me).cup ??= []).push({ season: +n[1], round, rival: rival.id, legs: l })
      h.results++
    }
  }
  h.missed = [...new Set(h.missed)]
  // A list without these sheets keeps what an earlier import brought in.
  const out = rows.map((r): Row => {
    if (!r.player) return r
    const old = players.get(r.player.id) === r.player ? existing.find(p => p.id === r.player!.id)?.legacy : undefined, now = add.get(r.player.id)
    const legacy: Legacy = { ...r.player.legacy }
    for (const [k, read] of [['legs', winners], ['titles', winners], ['cup', cups]] as const) { delete legacy[k]; const v = read ? now?.[k] : old?.[k]; if (v?.length) Object.assign(legacy, { [k]: v }) }
    const more = old?.darts && legacy.darts && legacy.darts > old.darts ? `List shows ${(legacy.darts - old.darts).toLocaleString('en-GB')} more darts than before` : undefined
    return { ...r, message: [r.message, more].filter(Boolean).join(' · ') || undefined, player: { ...r.player, ...(Object.keys(legacy).length ? { legacy } : {}) } }
  })
  return { rows: out, history: h }
}
