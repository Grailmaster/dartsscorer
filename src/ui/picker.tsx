import { useState } from 'react'
import { useStore } from '../data/store'
import type { Player } from '../domain/types'
import { norm } from '../domain/util'
import { driftLabel, useDerived } from './derived'
import { Avatar, Empty, Icon, num } from './common'

export const facts = (p: Player) => [p.brand, p.model !== p.name ? p.model : undefined, p.weightG ? `${p.weightG} g` : undefined].filter(Boolean).join(' · ')
/** List of active sets with search. Single choice calls onPick at once; multiple choice keeps a selection. */
export function PlayerPicker({ selected, onToggle, exclude = [], multi }: { selected: string[]; onToggle: (id: string) => void; exclude?: string[]; multi?: boolean }) {
  const players = useStore(s => s.players), d = useDerived(), [q, setQ] = useState('')
  const chosen = new Set(selected)
  const list = players.filter(p => p.active && !exclude.includes(p.id) && (!q || norm(`${p.name} ${p.brand ?? ''} ${p.model ?? ''}`).includes(norm(q))))
    .sort((a, b) => Number(!!b.favourite) - Number(!!a.favourite) || (d.elo.rating.get(b.id) ?? 0) - (d.elo.rating.get(a.id) ?? 0))
  return <div className="picker">
    <label className="search"><Icon n="search" /><input type="search" placeholder="Search name or brand" value={q} onChange={e => setQ(e.target.value)} aria-label="Search dart sets" /></label>
    {!list.length && <Empty>No active set matches.</Empty>}
    <ul className="list">{list.map(p => <li key={p.id}><button className={'item' + (chosen.has(p.id) ? ' chosen' : '')} aria-pressed={multi ? chosen.has(p.id) : undefined} onClick={() => onToggle(p.id)}>
      <Avatar p={p} /><span className="grow"><b>{p.name}</b><small>{[facts(p), driftLabel(d.drift.get(p.id))].filter(Boolean).join(' · ')}</small></span><span className="figures"><b>{Math.round(d.elo.rating.get(p.id)!)}</b><small>TOP {num(d.top.now.get(p.id)?.value, 1)}</small></span></button></li>)}</ul>
  </div>
}
