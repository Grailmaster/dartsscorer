import { canFinish, routes } from './checkout'
import { replay } from './match'
import type { MatchDoc } from './types'
import { points } from './x01'

export const SOUNDS = ['roar-180', 'applause-big', 'applause-short', 'crowd-laugh', 'crowd-aww', 'crowd-ambience'] as const
export type Sound = typeof SOUNDS[number]
export type CrowdGroup = 'crowdScores' | 'crowdFinishes' | 'crowdLaugh' | 'crowdAww'
export interface Reaction { sound: Sound; group: CrowdGroup }
const r = (sound: Sound, group: CrowdGroup): Reaction => ({ sound, group })

/** How the crowd reacts to the last visit, or null when it stays quiet. */
export function reaction(m: Pick<MatchDoc, 'rules' | 'starter' | 'darts'>): Reaction | null {
  const st = replay(m.rules, m.starter, m.darts), v = st.legs.at(-1)?.visits.at(-1)
  if (!v || v.outcome === 'open') return null
  if (v.outcome === 'win') return st.over || v.scored >= 170 ? r('applause-big', 'crowdFinishes') : v.scored >= 100 ? r('applause-short', 'crowdFinishes') : null
  if (v.outcome === 'bust') return canFinish(v.before, 3, m.rules.out) ? r('crowd-aww', 'crowdAww') : null
  if (v.scored === 180) return r('roar-180', 'crowdScores')
  if (v.scored >= 140) return r('applause-short', 'crowdScores')
  if (v.darts.map(d => d.f).sort().join() === 'S1,S20,S5') return r('crowd-laugh', 'crowdLaugh')
  // At least two darts at a finish that would have won the match.
  const first = m.darts.length - v.darts.length, chances: number[] = []
  let rest = v.before
  v.darts.forEach((d, i) => { if (v.openedBefore && routes(rest, 1, m.rules.out).length) chances.push(i); rest -= points(d.f) })
  if (chances.length < 2) return null
  const i = chances[0], left = v.before - v.darts.slice(0, i).reduce((n, d) => n + points(d.f), 0)
  const won = replay(m.rules, m.starter, [...m.darts.slice(0, first + i), { ...m.darts[first + i], f: routes(left, 1, m.rules.out)[0][0] }])
  return won.over ? r('crowd-aww', 'crowdAww') : null
}
