import { get } from '../data/store'

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
export function words(n: number): string {
  if (n < 20) return ONES[n]
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '')
  return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ' and ' + words(n % 100) : ''}`
}
export const ordinal = (n: number) => ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth'][n - 1] ?? words(n)
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

export function voices(): SpeechSynthesisVoice[] { return 'speechSynthesis' in window ? speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith('en')) : [] }
/** British men first, in a fixed order, so that every browser on one device settles on the same voice. */
const MEN = ['daniel', 'oliver', 'arthur', 'jamie', 'ryan', 'george', 'thomas', 'male']
const WOMEN = /\b(female|kate|serena|martha|stephanie|fiona|moira|samantha|karen|tessa|hazel|susan|libby|sonia|victoria|zira|catherine|nicky|allison|ava|joelle|zoe)\b/i
export function bestVoice<V extends { name: string; lang: string; localService: boolean }>(list: V[]): V | undefined {
  const score = (v: V) => {
    const name = v.name.toLowerCase(), man = MEN.findIndex(m => new RegExp(`\\b${m}\\b`).test(name))
    return (/[-_]GB/i.test(v.lang) ? 100 : 0) + (WOMEN.test(name) ? 0 : man >= 0 ? 60 - man * 4 : 20) + (/premium|enhanced|natural/.test(name) ? 2 : 0) + (v.localService ? 1 : 0)
  }
  return [...list].sort((a, b) => score(b) - score(a))[0]
}
function voice() { const list = voices(); return list.find(v => v.voiceURI === get().settings.voice) ?? bestVoice(list) }

// Browsers load their voices late. Until they are there, a call would come in whatever voice the browser picks.
let waiting: (() => void)[] | null = null
export function primeVoices() {
  if (!('speechSynthesis' in window) || speechSynthesis.getVoices().length) return
  waiting = []
  const go = () => { const w = waiting; waiting = null; w?.forEach(f => f()) }
  speechSynthesis.addEventListener?.('voiceschanged', go, { once: true }); setTimeout(go, 1500)
}
export function hush() { if (waiting) waiting = []; if ('speechSynthesis' in window && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel() }
export function say(text: string, style: 'normal' | 'big' = 'normal') {
  if (!('speechSynthesis' in window) || get().settings.caller === 'off') return
  if (waiting) { waiting.push(() => say(text, style)); return }
  const u = new SpeechSynthesisUtterance(text), v = voice()
  if (v) { u.voice = v; u.lang = v.lang } else u.lang = 'en-GB'
  u.volume = get().settings.volume; u.rate = style === 'big' ? 0.82 : 1.02; u.pitch = style === 'big' ? 1.12 : 0.95
  if (held) audio()
  speechSynthesis.speak(u)
}
const mode = () => get().settings.caller
const full = () => mode() === 'full' || mode() === 'arena'
const spoken = (name: string, side: number) => get().settings.names ? name.replace(/^[A-Z]-/, '') : side ? 'Player two' : 'Player one'
export const call = {
  start: (name: string, side: number) => { hush(); if (full()) say(`First leg. ${spoken(name, side)} to throw first. Game on!`, mode() === 'arena' ? 'big' : 'normal') },
  leg: (n: number, name: string, side: number) => { hush(); if (full()) say(`${cap(ordinal(n))} leg. ${spoken(name, side)} to throw first. Game on!`) },
  score: (n: number) => { hush(); if (mode() !== 'off') say(n === 0 ? 'No score.' : `${cap(words(n))}!`, n >= 100 ? 'big' : 'normal'); if (n === 180) cheer(2.6) },
  bust: () => { hush(); say('No score.') },
  require: (name: string, side: number, n: number) => { if (full() && get().settings.checkoutCalls) say(`${spoken(name, side)}, you require ${words(n)}.`) },
  shot: (what: string, name: string, side: number, match: boolean) => { hush(); if (mode() !== 'off') say(match ? `Game shot, and the match! ${spoken(name, side)}!` : `Game shot, and the ${what}! ${spoken(name, side)}!`, 'big'); cheer(match ? 3.5 : 1.6) },
}

let ctx: AudioContext | null = null
const audio = () => { ctx ??= new AudioContext(); if (ctx.state === 'suspended') void ctx.resume(); return ctx }
let held: { tone: OscillatorNode; gain: GainNode } | null = null
/**
 * Keeps the sound output open during a match. Some devices click when they close it after each spoken call.
 * A 30 Hz tone at about -68 dB is far too quiet to hear, but unlike pure silence it counts as sound.
 */
export function holdOutput(on: boolean) {
  try {
    if (on && !held) {
      const c = audio(), tone = c.createOscillator(), gain = c.createGain()
      tone.frequency.value = 30; gain.gain.setValueAtTime(0, c.currentTime); gain.gain.linearRampToValueAtTime(0.0004, c.currentTime + 0.2)
      tone.connect(gain).connect(c.destination); tone.start(); held = { tone, gain }
    } else if (!on && held) {
      const { tone, gain } = held, t = audio().currentTime
      held = null; gain.gain.setTargetAtTime(0, t, 0.05); tone.stop(t + 0.4)
    }
  } catch { /* no audio device */ }
}
let noise: AudioBuffer | null = null
function burst(freq: number, q: number, peak: number, attack: number, length: number, wobble = 0) {
  const c = audio()
  if (!noise) { noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1 }
  const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime
  s.buffer = noise; s.loop = true; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak * get().settings.volume + 0.0001, t + attack)
  for (let i = 1; i <= wobble; i++) g.gain.linearRampToValueAtTime(peak * get().settings.volume * (0.7 + Math.random() * 0.4), t + attack + ((length - attack) * i) / (wobble + 2))
  g.gain.exponentialRampToValueAtTime(0.0001, t + length)
  s.connect(f).connect(g).connect(c.destination); s.start(); s.stop(t + length + 0.05)
}
/** Dull thud of a dart in sisal, or a wire tick for a miss. */
export function thud(miss: boolean) { if (get().settings.effects) try { if (miss) burst(2600, 6, 0.18, 0.002, 0.07); else { burst(210, 1.4, 0.9, 0.002, 0.11); burst(1400, 1, 0.12, 0.001, 0.03) } } catch { /* no audio device */ } }
export function cheer(seconds: number) { if (get().settings.crowd && get().settings.effects) try { burst(900, 0.5, 0.16, 0.35, seconds, 10); burst(2200, 0.7, 0.08, 0.5, seconds, 14) } catch { /* no audio device */ } }
