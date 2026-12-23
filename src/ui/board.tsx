import type { Field } from '../domain/x01'
export const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5]
const R = { bull: 7, sb: 17, t1: 98, t2: 108, d1: 160, d2: 170 }
const pt = (r: number, deg: number) => { const a = ((deg - 90) * Math.PI) / 180; return `${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}` }
const ring = (r1: number, r2: number, i: number) => { const a = i * 18 - 9, b = a + 18; return `M${pt(r1, a)}L${pt(r2, a)}A${r2} ${r2} 0 0 1 ${pt(r2, b)}L${pt(r1, b)}A${r1} ${r1} 0 0 0 ${pt(r1, a)}Z` }
/** The board as an input, or as a heat map when `heat` gives a value from 0 to 1 per field. */
export function Board({ onPick, heat, mark, title }: { onPick?: (f: Field) => void; heat?: (f: Field) => number; mark?: Field; title?: (f: Field) => string }) {
  const seg = (f: Field, d: string, base: string) => (
    <path key={f + d} d={d} fill={heat ? `color-mix(in oklab, #1b3050, #54E6BD ${Math.round(heat(f) * 100)}%)` : base} stroke={mark === f ? '#FFC769' : '#08111E'} strokeWidth={mark === f ? 2.5 : 1} onClick={onPick && (() => onPick(f))} style={onPick && { cursor: 'pointer' }}><title>{title?.(f) ?? f}</title></path>)
  const circle = (r: number) => `M0 ${-r}A${r} ${r} 0 1 1 0 ${r}A${r} ${r} 0 1 1 0 ${-r}Z`
  return (
    <svg viewBox="-200 -200 400 400" className="board" role="img" aria-label="Dartboard">
      <circle r="198" fill="#0d1a2c" onClick={onPick && (() => onPick('M'))}><title>Miss</title></circle>
      {ORDER.flatMap((n, i) => { const dark = i % 2 === 0; return [
        seg('S' + n, ring(R.sb, R.t1, i), dark ? '#142339' : '#e9dfc7'), seg('T' + n, ring(R.t1, R.t2, i), dark ? '#d5483f' : '#2f9c77'),
        seg('S' + n, ring(R.t2, R.d1, i), dark ? '#142339' : '#e9dfc7'), seg('D' + n, ring(R.d1, R.d2, i), dark ? '#d5483f' : '#2f9c77')] })}
      {seg('SB', circle(R.sb), '#2f9c77')}{seg('DB', circle(R.bull), '#d5483f')}
      {ORDER.map((n, i) => { const [x, y] = pt(184, i * 18).split(' '); return <text key={n} x={x} y={y} fill="#F5F8FC" fontSize="17" fontWeight="650" textAnchor="middle" dominantBaseline="central" pointerEvents="none">{n}</text> })}
    </svg>)
}
/** Decorative arch of board segments behind headings. */
export const Arch = () => (
  <svg className="arch" viewBox="-200 -200 400 200" aria-hidden="true">
    {ORDER.map((n, i) => <g key={n} fill="none" stroke={i % 2 ? '#54E6BD' : '#FFC769'} strokeWidth=".7"><path d={ring(150, 160, i)} opacity=".9" /><path d={ring(92, 102, i)} opacity=".6" /><path d={ring(60, 170, i)} opacity=".22" /></g>)}
  </svg>)
