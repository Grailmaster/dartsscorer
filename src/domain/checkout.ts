import { canClose, FIELDS, isDouble, points, type Field, type OutRule } from './x01'

/** Common double-out chart. Used before the generic ordering, which can prefer awkward routes. */
const CHART: Record<number, string> = Object.fromEntries(`
170 T20 T20 DB|167 T20 T19 DB|164 T20 T18 DB|161 T20 T17 DB|160 T20 T20 D20|158 T20 T20 D19|157 T20 T19 D20|156 T20 T20 D18
155 T20 T19 D19|154 T20 T18 D20|153 T20 T19 D18|152 T20 T20 D16|151 T20 T17 D20|150 T20 T18 D18|149 T20 T19 D16|148 T20 T20 D14
147 T20 T17 D18|146 T20 T18 D16|145 T20 T19 D14|144 T20 T20 D12|143 T20 T17 D16|142 T20 T14 D20|141 T20 T19 D12|140 T20 T20 D10
139 T20 T13 D20|138 T20 T18 D12|137 T20 T19 D10|136 T20 T20 D8|135 T20 T17 D12|134 T20 T14 D16|133 T20 T19 D8|132 T20 T16 D12
131 T20 T13 D16|130 T20 T18 D8|129 T19 T16 D12|128 T18 T14 D16|127 T20 T17 D8|126 T19 T19 D6|125 T20 T19 D4|124 T20 T16 D8
123 T19 T16 D9|122 T18 T18 D7|121 T20 S11 DB|120 T20 S20 D20|119 T19 T12 D13|118 T20 S18 D20|117 T20 S17 D20|116 T20 S16 D20
115 T20 S15 D20|114 T20 S14 D20|113 T20 S13 D20|112 T20 S12 D20|111 T20 S19 D16|110 T20 S18 D16|109 T20 S17 D16|108 T20 S16 D16
107 T19 S18 D16|106 T20 S14 D16|105 T20 S13 D16|104 T18 S18 D16|103 T19 S14 D16|102 T20 S10 D16|101 T17 S18 D16|100 T20 D20
99 T19 S10 D16|98 T20 D19|97 T19 D20|96 T20 D18|95 T19 D19|94 T18 D20|93 T19 D18|92 T20 D16|91 T17 D20|90 T18 D18|89 T19 D16
88 T20 D14|87 T17 D18|86 T18 D16|85 T15 D20|84 T20 D12|83 T17 D16|82 T14 D20|81 T19 D12|80 T20 D10|79 T13 D20|78 T18 D12
77 T19 D10|76 T20 D8|75 T17 D12|74 T14 D16|73 T19 D8|72 T16 D12|71 T13 D16|70 T18 D8|69 T19 D6|68 T20 D4|67 T17 D8|66 T10 D18
65 SB D20|64 T16 D8|63 T13 D12|62 T10 D16|61 T15 D8|60 S20 D20|59 S19 D20|58 S18 D20|57 S17 D20|56 S16 D20|55 S15 D20|54 S14 D20
53 S13 D20|52 S12 D20|51 S11 D20|50 S10 D20|49 S9 D20|48 S16 D16|47 S15 D16|46 S14 D16|45 S13 D16|44 S12 D16|43 S11 D16|42 S10 D16
41 S9 D16|39 S7 D16|37 S5 D16|35 S3 D16|33 S1 D16|31 S15 D8|29 S13 D8|27 S11 D8|25 S9 D8|23 S7 D8|21 S5 D8|19 S3 D8|17 S1 D8
15 S7 D4|13 S5 D4|11 S3 D4|9 S1 D4|7 S3 D2|5 S1 D2|3 S1 D1`.trim().split(/[\n|]/).map(l => { const [n, ...r] = l.split(' '); return [Number(n), r.join(' ')] }))

const LAST = ['D20', 'D16', 'D18', 'D12', 'D10', 'D8', 'DB']
const SCORING = FIELDS.filter(f => f !== 'M')
const lastRank = (f: Field) => {
  const i = LAST.indexOf(f)
  return i >= 0 ? i : (isDouble(f) ? 100 : 200) + 60 - points(f)
}
const ORDER = new Map(FIELDS.map((f, i) => [f, i]))

function compare(a: Field[], b: Field[]): number {
  if (a.length !== b.length) return a.length - b.length
  const l = lastRank(a[a.length - 1]) - lastRank(b[b.length - 1])
  if (l) return l
  for (let i = 0; i < a.length; i++) { const d = points(b[i]) - points(a[i]); if (d) return d }
  for (let i = 0; i < a.length; i++) { const d = ORDER.get(a[i])! - ORDER.get(b[i])!; if (d) return d }
  return 0
}

/** True if the route is legal for this rest, rule and number of darts. */
export function validRoute(rest: number, route: Field[], out: OutRule, darts = 3): boolean {
  if (!route.length || route.length > darts || !canClose(out, route[route.length - 1])) return false
  let r = rest
  for (const [i, f] of route.entries()) {
    r -= points(f)
    const last = i === route.length - 1
    if (last ? r !== 0 : r <= 0 || (r === 1 && out !== 'straight')) return false
  }
  return true
}

const cache = new Map<string, Field[][]>()
/** Legal routes with at most `darts` darts, best first. */
export function routes(rest: number, darts: number, out: OutRule): Field[][] {
  if (rest < 1 || rest > 60 * darts || darts < 1) return []
  const key = `${rest}/${darts}/${out}`
  const hit = cache.get(key)
  if (hit) return hit
  const closers = (n: number) => SCORING.filter(f => points(f) === n && canClose(out, f)).map(f => [f])
  let found: Field[][] = closers(rest)
  // Only the shortest length matters for the top three, unless there are fewer than three routes.
  if (darts >= 2 && found.length < 3) for (const a of SCORING) for (const c of closers(rest - points(a))) found.push([a, ...c])
  if (darts >= 3 && found.length < 3) for (const a of SCORING) for (const b of SCORING) {
    const left = rest - points(a) - points(b)
    if (left > 0) for (const c of closers(left)) found.push([a, b, ...c])
  }
  found = found.filter(r => validRoute(rest, r, out, darts)).sort(compare)
  const chart = out === 'double' ? CHART[rest]?.split(' ') : undefined
  if (chart && chart.length <= darts) found = [chart, ...found.filter(r => r.join() !== chart.join())]
  found = found.slice(0, 12)
  cache.set(key, found)
  return found
}
export const canFinish = (rest: number, darts: number, out: OutRule) => routes(rest, darts, out).length > 0

/** The field that wins with this dart, if one exists. */
export const directFinish = (rest: number, f: Field, out: OutRule) => canClose(out, f) && points(f) === rest

export interface Advice { kind: 'checkout' | 'setup'; route: Field[]; alternatives: Field[][]; leaves?: number }
export function advise(rest: number, darts: number, out: OutRule, favourites: Record<string, string> = {}): Advice | null {
  const fav = favourites[rest]?.split(' ')
  let list = routes(rest, darts, out)
  if (fav && validRoute(rest, fav, out, darts)) list = [fav, ...list.filter(r => r.join() !== fav.join())]
  if (list.length) return { kind: 'checkout', route: list[0], alternatives: list.slice(1, 4) }
  if (rest > 230) return null
  const good = [40, 32, 36, 24, 20, 16]
  const pool = rest <= 60
    ? good.map(g => 'S' + (rest - g)).filter(f => ORDER.has(f))
    : ['T20', 'T19', 'T18', 'T17', 'T16', 'T15', 'SB', 'S20', 'S19', 'S18', 'S17', 'S16', 'S15', 'S14', 'S13', 'S12', 'S11', 'S10']
  for (const f of pool) {
    const left = rest - points(f)
    if (left > 1 && canFinish(left, darts > 1 ? darts - 1 : 3, out)) return { kind: 'setup', route: [f], alternatives: [], leaves: left }
  }
  for (const f of pool) {
    const left = rest - points(f)
    if (left > 1 && canFinish(left, 3, out)) return { kind: 'setup', route: [f], alternatives: [], leaves: left }
  }
  return null
}
