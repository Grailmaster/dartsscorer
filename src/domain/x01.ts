/** X01 rules. Pure functions, no UI and no storage. */
export type Field = string // S1–S20, D1–D20, T1–T20, SB, DB, M
export type InRule = 'straight' | 'double' | 'master'
export type OutRule = 'straight' | 'double' | 'master'
export type Side = 0 | 1

export const FIELDS: Field[] = [
  ...['S', 'D', 'T'].flatMap(m => Array.from({ length: 20 }, (_, i) => m + (i + 1))), 'SB', 'DB', 'M',
]
const POINTS = new Map(FIELDS.map(f => [f,
  f === 'M' ? 0 : f === 'SB' ? 25 : f === 'DB' ? 50 : Number(f.slice(1)) * ({ S: 1, D: 2, T: 3 } as Record<string, number>)[f[0]]]))

export const isField = (f: string): f is Field => POINTS.has(f)
export function points(f: Field): number {
  const p = POINTS.get(f)
  if (p === undefined) throw new Error('Check the selected field')
  return p
}
export const isDouble = (f: Field) => f[0] === 'D'
export const isTreble = (f: Field) => f[0] === 'T'

/** Text shown for a field. */
export const label = (f: Field) => f === 'SB' ? '25' : f === 'DB' ? 'Bull' : f === 'M' ? 'Miss' : f[0] === 'S' ? f.slice(1) : f

/** Accepts typed codes such as S20, d16, 25, BULL, M or a bare number. */
export function parseField(text: string): Field | null {
  const t = text.trim().toUpperCase()
  if (t === '25' || t === 'SB') return 'SB'
  if (t === 'BULL' || t === 'DB' || t === '50') return 'DB'
  if (t === 'M' || t === 'MISS' || t === '0') return 'M'
  if (/^\d{1,2}$/.test(t)) return isField('S' + Number(t)) ? 'S' + Number(t) : null
  return isField(t) ? t : null
}

export const canOpen = (rule: InRule, f: Field) =>
  rule === 'straight' || isDouble(f) || (rule === 'master' && isTreble(f))
export const canClose = (rule: OutRule, f: Field) =>
  f !== 'M' && (rule === 'straight' || isDouble(f) || (rule === 'master' && isTreble(f)))

export interface DartResult { opened: boolean; effective: number; rest: number; outcome: 'open' | 'bust' | 'win' }
export function throwDart(rest: number, opened: boolean, f: Field, inRule: InRule, outRule: OutRule): DartResult {
  const nowOpen = opened || canOpen(inRule, f)
  const effective = nowOpen ? points(f) : 0
  const after = rest - effective
  const outcome = after === 0 ? (canClose(outRule, f) ? 'win' : 'bust')
    : after < 0 || (after === 1 && outRule !== 'straight') ? 'bust' : 'open'
  return { opened: nowOpen, effective, rest: after, outcome }
}
