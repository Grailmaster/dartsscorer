import { get } from '../data/store'
import { SOUNDS, type Reaction, type Sound } from '../domain/crowd'
import { audio } from './audio'

const urls = import.meta.glob<string>('../sounds/*.{mp3,m4a}', { query: '?url', import: 'default', eager: true })
/** The recordings in the app, by sound. A sound can have several versions. */
export const RECORDINGS = new Map<Sound, string[]>(SOUNDS.flatMap(s => {
  const l = Object.entries(urls).filter(([k]) => new RegExp(`/${s}(-\\d+)?\\.\\w+$`).test(k)).map(([, u]) => u)
  return l.length ? [[s, l]] : []
}))
const buffers = new Map<string, Promise<AudioBuffer>>()
function load(url: string) {
  let b = buffers.get(url)
  if (!b) { b = fetch(url).then(r => r.arrayBuffer()).then(d => audio().decodeAudioData(d)); b.catch(() => buffers.delete(url)); buffers.set(url, b) }
  return b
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
  const list = RECORDINGS.get(sound); if (!list) return
  quiet(); const mine = turn
  try {
    const buffer = await load(list[Math.floor(Math.random() * list.length)]); if (mine !== turn) return
    const c = audio(), source = c.createBufferSource(), gain = c.createGain()
    const level = () => get().settings.volume * (talking() ? 0.25 : 0.9)
    source.buffer = buffer; gain.gain.setValueAtTime(level(), c.currentTime); source.connect(gain).connect(c.destination); source.start()
    const timer = window.setInterval(() => gain.gain.setTargetAtTime(level(), c.currentTime, 0.12), 100), it = { gain, source, timer }
    source.onended = () => { clearInterval(timer); if (playing === it) playing = null }
    playing = it
  } catch { /* no audio device */ }
}
export function react(r: Reaction | null) { const s = get().settings; if (r && s.crowd && s[r.group]) void play(r.sound) }

/** Quiet murmur of the hall during a match. Returns the way to end it. */
export function murmur(): () => void {
  let end = () => {}, off = false
  const list = RECORDINGS.get('crowd-ambience')
  if (list) load(list[0]).then(buffer => {
    if (off) return
    const c = audio(), source = c.createBufferSource(), gain = c.createGain()
    source.buffer = buffer; source.loop = true; gain.gain.setValueAtTime(0, c.currentTime); gain.gain.setTargetAtTime(get().settings.volume * 0.12, c.currentTime, 0.8)
    source.connect(gain).connect(c.destination); source.start()
    end = () => { gain.gain.setTargetAtTime(0, c.currentTime, 0.2); source.stop(c.currentTime + 1.2) }
  }).catch(() => {})
  return () => { off = true; end() }
}
/** Decodes the recordings ahead of time, so that the first reaction is not late. */
export function prepareCrowd() { try { for (const l of RECORDINGS.values()) for (const u of l) load(u).catch(() => {}) } catch { /* no audio device */ } }
