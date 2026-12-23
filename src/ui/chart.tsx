import { useState } from 'react'
import { date, num } from './common'

export interface Series { name: string; points: { t: number; v: number; note?: string }[] }
/* Checked for colour-blind separation and contrast on the #142339 panel. */
export const SERIES = ['#3987e5', '#d95926', '#199e70', '#c98500']
/** One measure over match order or time, with a crosshair and a table for exact values. */
export function LineChart({ title, series, digits = 1, by = 'match', slots }: { title: string; series: Series[]; digits?: number; by?: 'match' | 'date'; slots?: number[] }) {
  const [at, setAt] = useState<number | null>(null), [table, setTable] = useState(false)
  const W = innerWidth < 640 ? 360 : 640, H = W === 360 ? 190 : 220, L = 44, Rr = 14, T = 14, B = 26, all = series.flatMap(s => s.points)
  if (!all.length) return null
  const lo0 = Math.min(...all.map(p => p.v)), hi0 = Math.max(...all.map(p => p.v)), span = hi0 - lo0 || 1, raw = span / 3, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map(k => k * mag).find(k => k >= raw)!
  const lo = Math.floor(lo0 / step) * step, hi = Math.max(lo + step, Math.ceil(hi0 / step) * step), ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step)
  const xs = by === 'date' ? [Math.min(...all.map(p => p.t)), Math.max(...all.map(p => p.t))] : [0, Math.max(...series.map(s => s.points.length)) - 1]
  const X = (p: { t: number }, i: number) => L + (((by === 'date' ? p.t : i) - xs[0]) / (xs[1] - xs[0] || 1)) * (W - L - Rr), Y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B)
  const near = (s: Series) => { if (at === null) return -1; let b = 0; s.points.forEach((p, i) => { if (Math.abs(X(p, i) - at) < Math.abs(X(s.points[b], b) - at)) b = i }); return b }
  const colour = (i: number) => SERIES[slots?.[i] ?? i]
  const move = (e: React.PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); setAt(((e.clientX - r.left) / r.width) * W) }
  return <figure className="chart"><figcaption><b>{title}</b><button className="link" onClick={() => setTable(!table)}>{table ? 'Chart' : 'Table'}</button></figcaption>
    {series.length > 1 && <ul className="legend">{series.map((s, i) => <li key={s.name}><i style={{ background: colour(i) }} />{s.name}</li>)}</ul>}
    {table ? <div className="scroll"><table><thead><tr><th>Set</th><th>Date</th><th>{title}</th><th>Match</th></tr></thead><tbody>{series.flatMap(s => [...s.points].reverse().slice(0, 200).map((p, i) => <tr key={s.name + i}><td>{s.name}</td><td>{date(p.t)}</td><td>{num(p.v, digits)}</td><td>{p.note}</td></tr>))}</tbody></table></div>
      : <div className="plot"><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title} over time`} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
        {ticks.map(v => <g key={v}><line x1={L} x2={W - Rr} y1={Y(v)} y2={Y(v)} stroke="#2a3d58" /><text x={L - 8} y={Y(v)} textAnchor="end" dominantBaseline="central">{num(v, step < 1 ? 1 : 0)}</text></g>)}
        <text x={L} y={H - 6}>{by === 'date' ? date(xs[0]) : 'Start'}</text><text x={W - Rr} y={H - 6} textAnchor="end">{by === 'date' ? date(xs[1]) : `Match ${xs[1]}`}</text>
        {series.map((s, i) => <g key={s.name}><path d={s.points.map((p, j) => `${j ? 'L' : 'M'}${X(p, j).toFixed(1)} ${Y(p.v).toFixed(1)}`).join('')} fill="none" stroke={colour(i)} strokeWidth="2" strokeLinejoin="round" />{s.points.length === 1 && <circle cx={X(s.points[0], 0)} cy={Y(s.points[0].v)} r="4" fill={colour(i)} />}</g>)}
        {at !== null && series.map((s, i) => { const j = near(s), p = s.points[j]; return p && <g key={s.name}>{i === 0 && <line x1={X(p, j)} x2={X(p, j)} y1={T} y2={H - B} stroke="#AEC1D6" strokeDasharray="3 3" />}<circle cx={X(p, j)} cy={Y(p.v)} r="5" fill={colour(i)} stroke="#142339" strokeWidth="2" /></g> })}
      </svg>{at !== null && <div className="tip" style={at > W / 2 ? { left: 48 } : { right: 8 }}>{series.map((s, i) => { const j = near(s), p = s.points[j]; return p && <p key={s.name}><i style={{ background: colour(i) }} /><b>{num(p.v, digits)}</b> {s.name}<small>{date(p.t)}{p.note ? ` · ${p.note}` : ''}{j ? ` · ${p.v >= s.points[j - 1].v ? '+' : '−'}${Math.abs(p.v - s.points[j - 1].v).toFixed(digits)}` : ''}</small></p> })}</div>}</div>}
  </figure>
}
