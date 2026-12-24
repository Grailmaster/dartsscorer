import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { useStore } from '../data/store'
import { Flag } from './flag'
import { flagOf } from '../domain/brands'
import type { Player } from '../domain/types'

/* Navigation by address hash, so that Back works on Android. */
const path = () => location.hash.replace(/^#\/?/, '')
export const useRoute = () => useSyncExternalStore(f => { addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, path).split('/')
export const go = (to: string, replace = false) => { if (replace) location.replace('#/' + to); else location.hash = '/' + to }
export const back = (to: string) => { if (history.length > 1) history.back(); else go(to, true) }

/* Messages and dialogs */
interface Ask { title: string; body?: ReactNode; yes: string; danger?: boolean; done: (ok: boolean) => void }
let toastText = '', ask: Ask | null = null, timer = 0
const subs = new Set<() => void>(), ping = () => subs.forEach(f => f())
const use = <T,>(f: () => T) => useSyncExternalStore(s => { subs.add(s); return () => subs.delete(s) }, f)
export function toast(t: string) { toastText = t; ping(); clearTimeout(timer); timer = window.setTimeout(() => { toastText = ''; ping() }, 3000) }
export const confirm = (a: Omit<Ask, 'done'>) => new Promise<boolean>(done => { ask = { ...a, done: ok => { ask = null; ping(); done(ok) } }; ping() })
/** Runs an action and shows its error, if any. */
export async function run<T>(f: () => Promise<T>): Promise<T | undefined> { try { return await f() } catch (e) { toast(e instanceof Error ? e.message : String(e)); return undefined } }
export function Overlays() {
  const t = use(() => toastText), a = use(() => ask)
  return <>
    {a && <Dialog title={a.title} onClose={() => a.done(false)} actions={<><button onClick={() => a.done(false)}>Cancel</button><button className={a.danger ? 'danger' : 'primary'} onClick={() => a.done(true)}>{a.yes}</button></>}>{a.body}</Dialog>}
    <div className={'toast' + (t ? ' on' : '')} role="status">{t}</div>
  </>
}
export function Dialog({ title, children, actions, onClose }: { title: string; children?: ReactNode; actions?: ReactNode; onClose?: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close() }, [])
  return <dialog ref={ref} aria-label={title} onCancel={e => { e.preventDefault(); onClose?.() }}>
    <header><h2>{title}</h2>{onClose && <button className="icon" aria-label="Close" onClick={onClose}><Icon n="close" /></button>}</header>
    <div className="dialog-body">{children}</div>{actions && <footer>{actions}</footer>}
  </dialog>
}

const ICONS: Record<string, string> = {
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', play: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 4.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zm0 3.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2z', cup: 'M7 4h10v5a5 5 0 0 1-10 0zM7 6H4c0 3 1 5 3.5 5M17 6h3c0 3-1 5-3.5 5M12 14v4M8 20h8', dart: 'M4 20l7-7M10 14l5-5 2-5 3 3-5 2-5 5M15 9V5M15 9h4',
  more: 'M11.6 5a.4.4 0 1 0 .8 0 .4.4 0 1 0-.8 0M11.6 12a.4.4 0 1 0 .8 0 .4.4 0 1 0-.8 0M11.6 19a.4.4 0 1 0 .8 0 .4.4 0 1 0-.8 0', chart: 'M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-8', gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM9 14.500a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z', back: 'M15 5l-7 7 7 7', close: 'M6 6l12 12M18 6L6 18', undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3', edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4', arrow: 'M5 12h14M13 6l6 6-6 6', plus: 'M12 5v14M5 12h14', star: 'M12 4l2.5 5.3 5.8.7-4.3 4 1.1 5.7L12 16.900l-5.1 2.8 1.1-5.7-4.3-4 5.8-.700z', search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.500L20 20',
}
export const Icon = ({ n }: { n: string }) => <svg className="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[n]} /></svg>

export function Page({ title, up, actions, children }: { title: string; up?: string; actions?: ReactNode; children: ReactNode }) {
  return <div className="page"><header className="top">{up !== undefined && <button className="icon" aria-label="Back" onClick={() => back(up)}><Icon n="back" /></button>}<h1>{title}</h1><div className="spacer" />{actions}</header>{children}</div>
}
export const Tabs = <T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) =>
  <div className="tabs" role="tablist" aria-label={label}>{options.map(([v, l]) => <button key={v} role="tab" aria-selected={v === value} onClick={() => onChange(v)}>{l}</button>)}</div>
export const Field = ({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) => <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
export const Toggle = ({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) =>
  <label className="toggle"><span>{label}{hint && <small>{hint}</small>}</span><input type="checkbox" role="switch" checked={value} onChange={e => onChange(e.target.checked)} /></label>
export const Choice = <T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) =>
  <div className="field"><span>{label}</span><div className="seg" role="radiogroup" aria-label={label}>{options.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={v === value} onClick={() => onChange(v)}>{l}</button>)}</div></div>
export const Stepper = ({ label, value, min, max, step = 1, onChange, hint }: { label: string; value: number; min: number; max: number; step?: number; onChange: (n: number) => void; hint?: string }) =>
  <div className="field"><span>{label}</span><div className="stepper"><button type="button" aria-label={`Fewer: ${label}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))}>−</button><output>{value}</output><button type="button" aria-label={`More: ${label}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))}>+</button></div>{hint && <small>{hint}</small>}</div>
export const Empty = ({ children, action }: { children: ReactNode; action?: ReactNode }) => <div className="empty"><p>{children}</p>{action}</div>
const hue = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)
/** Rank as the first column of a list, with gold, silver and bronze for the first three. */
export function Rank({ n, children }: { n: number | null; children?: ReactNode }) {
  return <span className="rank"><b className={n && n <= 3 ? 'medal m' + n : ''}>{n ?? '–'}</b>{children}</span>
}
export function Avatar({ p, size = 44 }: { p?: Player; size?: number }) {
  const src = useStore(s => p?.photoId ? s.assets.find(a => a.id === p.photoId)?.data : undefined)
  const t = (p?.brand ?? p?.name ?? '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase()
  const face = <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.36, background: src ? undefined : `oklch(0.42 0.07 ${hue(p?.brand ?? p?.name ?? '')})` }} aria-hidden="true">{src ? <img src={src} alt="" /> : t}</span>
  return flagOf(p) ? <span className="badged">{face}<Flag p={p} /></span> : face
}
export const num = (v: number | null | undefined, d = 2) => v === null || v === undefined ? '—' : v.toFixed(d)
export const pct = (v: number | null | undefined, d = 1) => v === null || v === undefined ? '—' : (v * 100).toFixed(d) + '%'
export const signed = (n: number, d = 0) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(d)
export const date = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
export const duration = (min: number) => min < 90 ? `${Math.round(min)} min` : `${Math.round(min / 60).toLocaleString('en-GB')} h`
export function download(data: Uint8Array | string, name: string, mime: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data as BlobPart], { type: mime })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000)
}
