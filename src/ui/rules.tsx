import type { Rules } from '../domain/match'
import { Choice, Stepper, Toggle } from './common'
/** Match format fields. `tables` allows a fixed number of legs, and therefore draws. */
export function RulesForm({ r, onChange, tables, more = true }: { r: Rules; onChange: (r: Rules) => void; tables?: boolean; more?: boolean }) {
  const set = (p: Partial<Rules>) => { const n = { ...r, ...p }; if (n.setsToWin === 1) delete n.winByTwo; onChange(n) }
  const best = (n: number) => n > 1 ? `Best of ${2 * n - 1}` : undefined
  return <div className="form">
    <Choice label="Starting score" value={r.start} options={[[301, '301'], [501, '501'], [701, '701'], [1001, '1001']]} onChange={start => set({ start })} />
    <Choice label="Check-out" value={r.out} options={[['double', 'Double Out'], ['master', 'Master Out'], ['straight', 'Straight Out']]} onChange={o => set({ out: o })} />
    {more && <Choice label="Check-in" value={r.in} options={[['straight', 'Straight In'], ['double', 'Double In'], ['master', 'Master In']]} onChange={i => set({ in: i })} />}
    {tables && <Toggle label="Play all legs" hint="A match can end in a draw" value={!!r.fixedLegs} onChange={v => { const n = { ...r }; if (v) { n.fixedLegs = 4; n.setsToWin = 1 } else delete n.fixedLegs; onChange(n) }} />}
    {r.fixedLegs ? <Stepper label="Legs to play" value={r.fixedLegs} min={2} max={50} step={2} onChange={n => set({ fixedLegs: n })} />
      : <div className="row2"><Stepper label="Sets to win" value={r.setsToWin} min={1} max={50} hint={best(r.setsToWin)} onChange={n => set({ setsToWin: n })} /><Stepper label="Legs to win" value={r.legsToWin} min={1} max={50} hint={best(r.legsToWin)} onChange={n => set({ legsToWin: n })} /></div>}
    {r.setsToWin > 1 && r.legsToWin === 3 && <Toggle label="Win by two in the deciding set" hint="One last leg at 5–5" value={!!r.winByTwo} onChange={v => set({ winByTwo: v })} />}
  </div>
}
