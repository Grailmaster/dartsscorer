import { useState } from 'react'
import { useStore } from '../data/store'
import type { Player } from '../domain/types'
import { norm } from '../domain/util'
import { driftLabel, useDerived } from './derived'
import { Avatar, Empty, Icon, num } from './common'

export const facts = (p: Player) => [p.brand, p.model !== p.name ? p.model : undefined, p.weightG ? `${p.weightG} g` : undefined, p.tungsten ? `${p.tungsten}%` : undefined].filter(Boolean).join(' · ')
const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
/** By company, then by name. Sets without a company come last. */
export const byCompany = (a: Player, b: Player) => Number(!a.brand) - Number(!b.brand) || order.compare(a.brand ?? '', b.brand ?? '') || order.compare(a.name, b.name)
/** List of active sets with search, grouped by company. Single choice calls onPick at once; multiple choice keeps a selection. */
export function PlayerPicker({ selected, onToggle, exclude = [], multi, byElo }: { selected: string[]; onToggle: (id: string) => void; exclude?: string[]; multi?: boolean; /** One list, highest Elo first, instead of groups by company. */ byElo?: boolean }) {
  const players = useStore(s => s.players), d = useDerived(), [q, setQ] = useState('')
  const chosen = new Set(selected), groups: { brand: string; sets: Player[] }[] = []
  for (const p of players.filter(p => p.active && !exclude.includes(p.id) && (!q || norm(`${p.name} ${p.brand ?? ''} ${p.model ?? ''}`).includes(norm(q)))).sort(byElo ? (a, b) => d.elo.rating.get(b.id)! - d.elo.rating.get(a.id)! : byCompany)) {
    const brand = byElo ? 'By Elo' : p.brand ?? 'No company', last = groups.at(-1)
    if (last && order.compare(last.brand, brand) === 0) last.sets.push(p); else groups.push({ brand, sets: [p] })
  }
  return <div className="picker">
    <label className="search"><Icon n="search" /><input type="search" placeholder="Search name or brand" value={q} onChange={e => setQ(e.target.value)} aria-label="Search dart sets" /></label>
    {!groups.length && <Empty>No active set matches.</Empty>}
    {groups.map(g => <section key={g.brand}><h3>{g.brand}<small>{multi ? `${g.sets.filter(p => chosen.has(p.id)).length} of ${g.sets.length}` : g.sets.length}</small></h3><ul className="list">{g.sets.map(p => <li key={p.id}><button className={'item' + (chosen.has(p.id) ? ' chosen' : '')} aria-pressed={multi ? chosen.has(p.id) : undefined} onClick={() => onToggle(p.id)}>
      <Avatar p={p} /><span className="grow"><b>{p.name}{p.favourite && ' ★'}</b><small>{[facts(byElo ? p : { ...p, brand: undefined }), driftLabel(d.drift.get(p.id))].filter(Boolean).join(' · ')}</small></span><span className="figures"><b>{Math.round(d.elo.rating.get(p.id)!)}</b><small>TOP {num(d.top.now.get(p.id)?.value, 1)}</small></span></button></li>)}</ul></section>)}
  </div>
}
