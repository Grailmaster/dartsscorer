/** Countries offered as flags. The first six are the ones with the most dart brands. */
export const COUNTRIES: [string, string][] = [
  ['GB-ENG', 'England'], ['JP', 'Japan'], ['DE', 'Germany'], ['NL', 'Netherlands'], ['NZ', 'New Zealand'], ['US', 'United States'],
  ['AU', 'Australia'], ['AT', 'Austria'], ['BE', 'Belgium'], ['CA', 'Canada'], ['CN', 'China'], ['CZ', 'Czechia'], ['DK', 'Denmark'], ['FI', 'Finland'], ['FR', 'France'], ['HK', 'Hong Kong'], ['IE', 'Ireland'], ['IT', 'Italy'],
  ['NO', 'Norway'], ['PH', 'Philippines'], ['PL', 'Poland'], ['GB-SCT', 'Scotland'], ['ZA', 'South Africa'], ['KR', 'South Korea'], ['SE', 'Sweden'], ['CH', 'Switzerland'], ['TW', 'Taiwan'], ['GB', 'United Kingdom'], ['GB-WLS', 'Wales'],
]
export const NO_FLAG = 'NONE'
/** Brands and the country each is known for. Only a suggestion: every dart set can have its own flag. */
const HOME: Record<string, string[]> = {
  'GB-ENG': ['Target', 'Harrows', 'Unicorn', 'Mission', 'Loxley', 'Perfect Nine', 'Datadart', 'Winmau', 'Designa', 'Ruthless', 'Legend Darts', 'Performance Darts', 'Pentathlon', 'Grandslam'],
  'GB-WLS': ['Red Dragon', 'Nodor'],
  JP: ['Target Japan', 'L-Style', 'Dynasty', 'Cosmo Darts', 'Trinidad', 'DMC', 'Green Room', 'TIGA', 'Joker Driver', 'S4 Darts', 'Samurai Darts', 'Basara', 'A-Flow', 'Monster Darts', 'G’s Darts', 'Unicorn Japan', 'Yoshimura Barrels', 'Harrows Japan'],
  NL: ['Bull’s', 'Bull’s NL', 'GOAT', 'KOTO', 'XQMax Darts', 'McKicks', 'Masterdarts', 'Longfield'],
  DE: ['Bull’s Germany', 'BEAZD', 'Precise 180', 'Darts Weissmann', 'Carromco', 'McDart', 'Karella', 'Dart König'],
  NZ: ['Shot', 'Puma Darts'],
  AU: ['Formula Sports'],
  US: ['Galaxy', 'Bottelsen', 'Viper', 'LaserDarts', 'Piranha', 'Voks', 'Halex', 'Arachnid', 'Accudart', 'Fat Cat'],
  CN: ['Cuesoul', 'CyeeLife', 'Caliburn', 'One80'],
  NO: ['Superdarts'],
  KR: ['Bulls Fighter'],
}
/** Ignores case, punctuation and the word "darts", so "Shot Darts" and "SHOT" are the same brand. */
const key = (s: string) => s.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/darts?$/, '')
const byBrand = new Map(Object.entries(HOME).flatMap(([c, l]) => l.map(b => [key(b), c] as const)))
byBrand.set('precice180', 'DE')
export const BRANDS = Object.values(HOME).flat()
export const brandFlag = (brand?: string): string | undefined => brand ? byBrand.get(key(brand)) : undefined
export const countryName = (code?: string) => COUNTRIES.find(c => c[0] === code)?.[1]
/** The flag to show: the one chosen for the set, otherwise the one of its brand. */
export const flagOf = (p?: { flag?: string; brand?: string }): string | undefined => p?.flag === NO_FLAG ? undefined : p?.flag || brandFlag(p?.brand)
const ALIAS: Record<string, string> = { uk: 'GB', greatbritain: 'GB', usa: 'US', holland: 'NL', deutschland: 'DE', niederlande: 'NL', neuseeland: 'NZ', grossbritannien: 'GB', eng: 'GB-ENG', wales: 'GB-WLS', korea: 'KR', none: NO_FLAG }
/** Reads a country code or name from a list. */
export function parseFlag(s?: string): string | undefined {
  if (!s?.trim()) return undefined
  const k = s.normalize('NFD').toLowerCase().replace(/[^a-z]/g, '')
  return COUNTRIES.find(([c, n]) => c.replace('-', '').toLowerCase() === k || n.toLowerCase().replace(/[^a-z]/g, '') === k)?.[0] ?? ALIAS[k]
}
