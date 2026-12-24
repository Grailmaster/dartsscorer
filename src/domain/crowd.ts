import { canFinish, routes } from './checkout'
import { replay } from './match'
import type { MatchDoc } from './types'
import { points } from './x01'

/** Every sound of the crowd, with its title. */
export const SOUNDS = { 80: '80 to 99', 100: '100 to 179', 180: '180', fish: 'Checkout of 170', match: 'Match won', laugh: '1, 5 and 20', aww: 'Near miss', hall: 'Murmur of the hall' } as const
export type Sound = `${keyof typeof SOUNDS}`
export type CrowdGroup = 'crowd80' | 'crowdScores' | 'crowdFinishes' | 'crowdLaugh' | 'crowdAww'
export interface Reaction { sound: Sound; group: CrowdGroup }
/** Which sound a file is meant for, judged by its name. */
export function soundOf(file: string): Sound | null {
  const n = file.toLowerCase().replace(/\.\w+$/, '')
  return /170|fish/.test(n) ? 'fish' : /180/.test(n) ? '180' : /laugh|1.?5.?20|26/.test(n) ? 'laugh' : /aww|miss|bust/.test(n) ? 'aww' : /ambien|murmur|hall/.test(n) ? 'hall' : /match|game|finish|win/.test(n) ? 'match' : /100|140/.test(n) ? '100' : /80/.test(n) ? '80' : null
}
const r = (sound: Sound, group: CrowdGroup): Reaction => ({ sound, group })

/** How the crowd reacts to the last visit, or null when it stays quiet. */
export function reaction(m: Pick<MatchDoc, 'rules' | 'starter' | 'darts'>): Reaction | null {
  const st = replay(m.rules, m.starter, m.darts), v = st.legs.at(-1)?.visits.at(-1)
  if (!v || v.outcome === 'open') return null
  if (v.outcome === 'win') return v.scored === 170 ? r('fish', 'crowdFinishes') : st.over ? r('match', 'crowdFinishes') : v.scored >= 100 ? r('100', 'crowdFinishes') : null
  if (v.outcome === 'bust') return canFinish(v.before, 3, m.rules.out) ? r('aww', 'crowdAww') : null
  if (v.scored === 180) return r('180', 'crowdScores')
  if (v.scored >= 100) return r('100', 'crowdScores')
  if (v.scored >= 80) return r('80', 'crowd80')
  if (v.darts.map(d => d.f).sort().join() === 'S1,S20,S5') return r('laugh', 'crowdLaugh')
  // At least two darts at a finish that would have won the match.
  const first = m.darts.length - v.darts.length, chances: number[] = []
  let rest = v.before
  v.darts.forEach((d, i) => { if (v.openedBefore && routes(rest, 1, m.rules.out).length) chances.push(i); rest -= points(d.f) })
  if (chances.length < 2) return null
  const i = chances[0], left = v.before - v.darts.slice(0, i).reduce((n, d) => n + points(d.f), 0)
  const won = replay(m.rules, m.starter, [...m.darts.slice(0, first + i), { ...m.darts[first + i], f: routes(left, 1, m.rules.out)[0][0] }])
  return won.over ? r('aww', 'crowdAww') : null
}

/**
 * Names the moment for which the hall murmurs, or '' for silence: the start of the match, and every visit
 * in which a checkout would win the set or the match. Within one visit the name stays the same.
 */
export function murmurFor(m: Pick<MatchDoc, 'rules' | 'starter' | 'darts'>): string {
  if (!m.darts.length) return 'start'
  const st = replay(m.rules, m.starter, m.darts), s = st.toThrow, leg = st.legs.at(-1)
  const route = st.over || !st.opened[s] ? undefined : routes(st.rest[s], st.dartsLeft, m.rules.out)[0]
  if (!route) return ''
  const last = m.darts[m.darts.length - 1], won = replay(m.rules, m.starter, [...m.darts, ...route.map(f => ({ ...last, f, a: undefined }))])
  if (!won.over && won.setsWon[s] === st.setsWon[s]) return ''
  return `${leg?.winner === undefined ? leg?.index : 'next'}/${leg?.visits.filter(v => v.outcome !== 'open').length}`
}
