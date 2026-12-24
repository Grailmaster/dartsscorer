export const uid = () => crypto.randomUUID()
/** Small seeded generator, so that a draw can be repeated exactly. */
export function rng(seed: number) {
  let a = seed >>> 0
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
export function shuffle<T>(list: T[], random: () => number): T[] {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}
export const norm = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
/** Nearest grip level from 1 to 5 in quarter steps, or undefined outside that range. */
export const gripLevel = (n?: number) => n !== undefined && n >= 1 && n <= 5 ? Math.round(n * 4) / 4 : undefined
export const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
/** Local calendar day of a moment, using the offset stored with it. */
export const dayOf = (t: number, o: number) => new Date(t + o * 60000).toISOString().slice(0, 10)
/** Quantile with linear interpolation on an ascending list. */
export function quantile(x: number[], q: number): number {
  const h = q * (x.length - 1), i = Math.floor(h)
  return x[i] + (h - i) * (x[Math.min(i + 1, x.length - 1)] - x[i])
}
