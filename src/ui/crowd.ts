import { commit, get, type Asset } from '../data/store'
import { SOUNDS, soundOf, type Reaction, type Sound } from '../domain/crowd'
import { audio } from './audio'

// Recordings are stored like photos: they stay with the user's own data and travel with the sync, never with the app.
const PREFIX = 'sound-', KEEP = 1_000_000, LONGEST = 16, RATE = 24_000
export const ALL = Object.keys(SOUNDS).sort((a, b) => order(a) - order(b)) as Sound[]
function order(s: string) { return ['80', '100', '180', 'fish', 'match', 'laugh', 'aww', 'hall'].indexOf(s) }
export const recording = (list: Asset[], s: Sound) => list.find(a => a.id === PREFIX + s)

interface Ready { buffer: AudioBuffer; /** Brings every recording to about the same loudness. */ gain: number }
const ready = new WeakMap<Asset, Promise<Ready>>()
const bytes = (url: string) => Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), c => c.charCodeAt(0))
/** Gain that lifts or lowers the loudest half second to one common level. */
export function levelling(data: Float32Array, rate: number): number {
  const size = Math.max(1, Math.round(rate / 2)); let loudest = 0
  for (let i = 0; i < data.length; i += size) { let sum = 0; const end = Math.min(data.length, i + size); for (let j = i; j < end; j++) sum += data[j] * data[j]; loudest = Math.max(loudest, Math.sqrt(sum / size)) }
  return loudest ? Math.min(4, 0.16 / loudest) : 1
}
function load(a: Asset): Promise<Ready> {
  let p = ready.get(a)
  if (!p) { p = audio().decodeAudioData(bytes(a.data).buffer as ArrayBuffer).then(buffer => ({ buffer, gain: levelling(buffer.getChannelData(0), buffer.sampleRate) })); p.catch(() => {}); ready.set(a, p) }
  return p
}
const talking = () => 'speechSynthesis' in window && (speechSynthesis.speaking || speechSynthesis.pending)

let playing: { gain: GainNode; source: AudioBufferSourceNode; timer: number } | null = null, turn = 0
export function quiet() {
  turn++
  if (!playing) return
  const { gain, source, timer } = playing, t = audio().currentTime
  playing = null; clearInterval(timer); gain.gain.cancelScheduledValues(t); gain.gain.setTargetAtTime(0, t, 0.15); source.stop(t + 1)
}
/** Plays one recording. While the caller speaks, the crowd stays in the background and then comes up. */
export async function play(sound: Sound) {
  const a = recording(get().assets, sound); if (!a) return
  quiet(); const mine = turn
  try {
    const r = await load(a); if (mine !== turn) return
    const c = audio(), source = c.createBufferSource(), gain = c.createGain()
    const level = () => r.gain * get().settings.volume * (talking() ? 0.3 : 1)
    source.buffer = r.buffer; gain.gain.setValueAtTime(level(), c.currentTime); source.connect(gain).connect(c.destination); source.start()
    const timer = window.setInterval(() => gain.gain.setTargetAtTime(level(), c.currentTime, 0.12), 100), it = { gain, source, timer }
    source.onended = () => { clearInterval(timer); if (playing === it) playing = null }
    playing = it
  } catch { /* no audio device */ }
}
export function react(r: Reaction | null) { const s = get().settings; if (r && s.crowd && s[r.group]) void play(r.sound) }

/** Quiet murmur of the hall that fades in, and out again after some seconds. Returns the way to end it early. */
export function murmur(seconds: number): () => void {
  let end = () => {}, off = false
  const a = recording(get().assets, 'hall')
  if (a) try {
    load(a).then(r => {
      if (off) return
      const c = audio(), source = c.createBufferSource(), gain = c.createGain()
      source.buffer = r.buffer; source.loop = true; gain.gain.setValueAtTime(0, c.currentTime); gain.gain.setTargetAtTime(r.gain * get().settings.volume * 0.12, c.currentTime, 0.8)
      source.connect(gain).connect(c.destination); source.start()
      const until = c.currentTime + seconds; gain.gain.setTargetAtTime(0, until - 2.5, 0.7); source.stop(until + 1)
      end = () => { const t = c.currentTime; if (t > until - 2.5) return; gain.gain.cancelScheduledValues(t); gain.gain.setTargetAtTime(0, t, 0.5); source.stop(t + 3) }
    }).catch(() => {})
  } catch { /* no audio device */ }
  return () => { off = true; end() }
}
/** Decodes the recordings ahead of time, so that the first reaction is not late. */
export function prepareCrowd() { try { for (const s of ALL) { const a = recording(get().assets, s); if (a) void load(a).catch(() => {}) } } catch { /* no audio device */ } }

/** 16-bit mono WAV file. */
export function wav(data: Float32Array, rate: number): Uint8Array {
  const out = new Uint8Array(44 + data.length * 2), v = new DataView(out.buffer), text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i) }
  text(0, 'RIFF'); v.setUint32(4, 36 + data.length * 2, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, data.length * 2, true)
  data.forEach((x, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true))
  return out
}
const dataUrl = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = () => no(r.error); r.readAsDataURL(b) })
async function store(sound: Sound, file: File): Promise<Asset> {
  const buffer = await audio().decodeAudioData(await file.arrayBuffer()).catch(() => { throw new Error(`${file.name} is not a sound this browser can play.`) })
  if (file.size <= KEEP) return { id: PREFIX + sound, mime: file.type, data: await dataUrl(file) }
  // Large files are shortened and stored in mono, so that the sync stays quick.
  const length = Math.min(LONGEST, buffer.duration), c = new OfflineAudioContext(1, Math.ceil(length * RATE), RATE), source = c.createBufferSource(), gain = c.createGain()
  source.buffer = buffer; if (buffer.duration > LONGEST) { gain.gain.setValueAtTime(1, length - 3); gain.gain.linearRampToValueAtTime(0, length) }
  source.connect(gain).connect(c.destination); source.start()
  return { id: PREFIX + sound, mime: 'audio/wav', data: await dataUrl(new Blob([wav((await c.startRendering()).getChannelData(0), RATE) as BlobPart], { type: 'audio/wav' })) }
}
/** Stores recordings. Without a given sound, each file name decides. Returns the names that fit no sound. */
export async function addRecordings(files: File[], sound?: Sound): Promise<{ added: Sound[]; unknown: string[] }> {
  const found = new Map<Sound, Asset>(), unknown: string[] = []
  for (const f of files) { const s = sound ?? soundOf(f.name); if (s) found.set(s, await store(s, f)); else unknown.push(f.name) }
  if (found.size) await commit(() => ({ assets: [...found.values()] }))
  return { added: [...found.keys()], unknown }
}
