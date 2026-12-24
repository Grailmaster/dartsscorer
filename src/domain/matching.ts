/**
 * Pairs up an even number of players so that the total cost is as small as possible (Edmonds' blossom algorithm, O(n³)).
 * `cost` is symmetric and never negative. Big integers keep several criteria exactly apart in one number.
 * Returns the partner of each player.
 */
export function cheapestPairs(n: number, cost: (i: number, j: number) => bigint): number[] {
  if (n % 2) throw new Error('An even number of players is needed.')
  if (!n) return []
  // The algorithm looks for the greatest weight. A large bonus per pair makes sure that nobody is left over.
  const size = 2 * n + 1, w: bigint[][] = Array.from({ length: size }, () => Array<bigint>(size).fill(0n))
  let most = 0n
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const c = cost(i, j); w[i + 1][j + 1] = c; if (c > most) most = c }
  const bonus = most * BigInt(n) + 1n
  for (let i = 1; i <= n; i++) for (let j = i + 1; j <= n; j++) w[i][j] = w[j][i] = 2n * (bonus - w[i][j])
  // Numbers 1 to n are players, higher ones blossoms (odd rings that act as one). `from` and `to` are the ends of an edge.
  const from = w.map((r, u) => r.map(() => u)), to = w.map(r => r.map((_, v) => v))
  const label = Array<bigint>(size).fill(0n), match = Array<number>(size).fill(0), slack = Array<number>(size).fill(0), base = Array.from({ length: size }, (_, i) => i <= n ? i : 0), parent = Array<number>(size).fill(0)
  const inside = w.map(r => r.map(() => 0)), state = Array<number>(size).fill(-1), seen = Array<number>(size).fill(0), ring: number[][] = w.map(() => [])
  let count = n, stamp = 0, queue: number[] = []
  const gap = (u: number, v: number) => label[from[u][v]] + label[to[u][v]] - w[from[u][v]][to[u][v]]
  const tighter = (u: number, x: number) => { if (!slack[x] || gap(u, x) < gap(slack[x], x)) slack[x] = u }
  const findSlack = (x: number) => { slack[x] = 0; for (let u = 1; u <= n; u++) if (w[u][x] > 0n && base[u] !== x && state[base[u]] === 0) tighter(u, x) }
  const enqueue = (x: number): void => { if (x <= n) queue.push(x); else ring[x].forEach(enqueue) }
  const setBase = (x: number, b: number): void => { base[x] = b; if (x > n) ring[x].forEach(y => setBase(y, b)) }
  /** Position in the ring, turned so that the way from the base to it is even. */
  const evenPath = (b: number, x: number) => {
    const at = ring[b].indexOf(x)
    if (at % 2 === 0) return at
    ring[b] = [ring[b][0], ...ring[b].slice(1).reverse()]
    return ring[b].length - at
  }
  const setMatch = (u: number, v: number): void => {
    match[u] = to[u][v]
    if (u <= n) return
    const inner = inside[u][from[u][v]], at = evenPath(u, inner)
    for (let i = 0; i < at; i++) setMatch(ring[u][i], ring[u][i ^ 1])
    setMatch(inner, v)
    ring[u] = [...ring[u].slice(at), ...ring[u].slice(0, at)]
  }
  const augment = (u: number, v: number) => {
    for (;;) {
      const next = base[match[u]]
      setMatch(u, v)
      if (!next) return
      setMatch(next, base[parent[next]])
      u = base[parent[next]]; v = next
    }
  }
  const meeting = (u: number, v: number) => {
    for (stamp++; u || v; [u, v] = [v, u]) {
      if (!u) continue
      if (seen[u] === stamp) return u
      seen[u] = stamp
      u = base[match[u]]
      if (u) u = base[parent[u]]
    }
    return 0
  }
  const shrink = (u: number, top: number, v: number) => {
    let b = n + 1
    while (b <= count && base[b]) b++
    if (b > count) count++
    label[b] = 0n; state[b] = 0; match[b] = match[top]
    const left: number[] = [], right: number[] = []
    for (let x = u; x !== top;) { const y = base[match[x]]; left.push(x, y); enqueue(y); x = base[parent[y]] }
    for (let x = v; x !== top;) { const y = base[match[x]]; right.push(x, y); enqueue(y); x = base[parent[y]] }
    ring[b] = [top, ...left.reverse(), ...right]
    setBase(b, b)
    for (let x = 1; x <= count; x++) w[b][x] = w[x][b] = 0n
    for (let x = 1; x <= n; x++) inside[b][x] = 0
    for (const s of ring[b]) {
      for (let x = 1; x <= count; x++) if (w[b][x] === 0n || gap(s, x) < gap(b, x)) {
        w[b][x] = w[s][x]; from[b][x] = from[s][x]; to[b][x] = to[s][x]
        w[x][b] = w[x][s]; from[x][b] = from[x][s]; to[x][b] = to[x][s]
      }
      for (let x = 1; x <= n; x++) if (inside[s][x]) inside[b][x] = s
    }
    findSlack(b)
  }
  const expand = (b: number) => {
    ring[b].forEach(s => setBase(s, s))
    const inner = inside[b][from[b][parent[b]]], at = evenPath(b, inner)
    for (let i = 0; i < at; i += 2) {
      const x = ring[b][i], y = ring[b][i + 1]
      parent[x] = from[y][x]; state[x] = 1; state[y] = 0; slack[x] = 0; findSlack(y); enqueue(y)
    }
    state[inner] = 1; parent[inner] = parent[b]
    for (let i = at + 1; i < ring[b].length; i++) { state[ring[b][i]] = -1; findSlack(ring[b][i]) }
    base[b] = 0
  }
  const useEdge = (a: number, b: number) => {
    const u = base[from[a][b]], v = base[to[a][b]]
    if (state[v] === -1) {
      parent[v] = from[a][b]; state[v] = 1
      const next = base[match[v]]
      slack[v] = slack[next] = 0; state[next] = 0; enqueue(next)
    } else if (state[v] === 0) {
      const top = meeting(u, v)
      if (!top) { augment(u, v); augment(v, u); return true }
      shrink(u, top, v)
    }
    return false
  }
  const grow = () => {
    state.fill(-1); slack.fill(0); queue = []
    for (let x = 1; x <= count; x++) if (base[x] === x && !match[x]) { parent[x] = 0; state[x] = 0; enqueue(x) }
    if (!queue.length) return false
    for (;;) {
      for (let q = 0; q < queue.length; q++) {
        const u = queue[q]
        if (state[base[u]] === 1) continue
        for (let v = 1; v <= n; v++) if (w[u][v] > 0n && base[u] !== base[v]) {
          if (gap(u, v) === 0n) { if (useEdge(u, v)) return true } else tighter(u, base[v])
        }
      }
      queue = []
      let d: bigint | null = null
      const least = (x: bigint) => { if (d === null || x < d) d = x }
      for (let b = n + 1; b <= count; b++) if (base[b] === b && state[b] === 1) least(label[b] / 2n)
      for (let x = 1; x <= count; x++) if (base[x] === x && slack[x]) { if (state[x] === -1) least(gap(slack[x], x)); else if (state[x] === 0) least(gap(slack[x], x) / 2n) }
      const step: bigint = d ?? 0n
      for (let u = 1; u <= n; u++) { if (state[base[u]] === 0) { if (label[u] <= step) return false; label[u] -= step } else if (state[base[u]] === 1) label[u] += step }
      for (let b = n + 1; b <= count; b++) if (base[b] === b) { if (state[b] === 0) label[b] += step * 2n; else if (state[b] === 1) label[b] -= step * 2n }
      for (let x = 1; x <= count; x++) if (base[x] === x && slack[x] && base[slack[x]] !== x && gap(slack[x], x) === 0n && useEdge(slack[x], x)) return true
      for (let b = n + 1; b <= count; b++) if (base[b] === b && state[b] === 1 && label[b] === 0n) expand(b)
    }
  }
  let top = 0n
  for (let u = 1; u <= n; u++) for (let v = 1; v <= n; v++) { inside[u][v] = u === v ? u : 0; if (w[u][v] > top) top = w[u][v] }
  for (let u = 1; u <= n; u++) label[u] = top / 2n
  while (grow());
  const out = match.slice(1, n + 1).map(x => x - 1)
  if (out.some((x, i) => x < 0 || out[x] !== i)) throw new Error('No complete pairing found.')
  return out
}
