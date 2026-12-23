import { useSyncExternalStore } from 'react'
import * as db from './db'
import { commit, get, keepCopy, subscribe } from './store'
import { liveMatch } from './actions'
import { read, reconcile, same, toBase, toFiles, write, type Base, type Files } from './merge'

/** Where the data goes: a private GitHub repository and a key that opens only that one. */
export interface Target { repo: string; token: string }
interface Saved { target: Target; on: boolean; at?: number }
interface Known { repo: string; head: string; files: Record<string, string>; base: Base }
export interface SyncState { target?: Target; on: boolean; busy: boolean; at?: number; error?: string }

const API = 'https://api.github.com', INFO = 'dartsscorer.json', FORMAT = 1, BATCH = 3_000_000
let state: SyncState = { on: false, busy: false }, known: Known | null = null
const subs = new Set<() => void>()
const set = (p: Partial<SyncState>) => { state = { ...state, ...p }; subs.forEach(f => f()) }
export const useSync = () => useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f) }, () => state)

class Http extends Error { constructor(readonly status: number, message: string) { super(message) } }
async function call(t: Target, path: string, o: { method?: string; body?: unknown; raw?: boolean } = {}): Promise<Response> {
  let r: Response
  try { r = await fetch(`${API}/repos/${t.repo}${path}`, { method: o.method ?? 'GET', cache: 'no-store', headers: { Authorization: `Bearer ${t.token}`, Accept: o.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', ...(o.body ? { 'Content-Type': 'application/json' } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined }) }
  catch { throw new Http(0, 'No connection. The app tries again later.') }
  if (r.ok) return r
  throw new Http(r.status, r.status === 401 ? 'GitHub no longer accepts the key. Disconnect in the sync settings, then connect with a new key.'
    : r.status === 403 || r.status === 429 ? (r.headers.get('x-ratelimit-remaining') === '0' || r.status === 429 ? 'GitHub asks for a pause. The app tries again later.' : 'The key may not write here. It needs the permission “Contents: Read and write”.')
      : r.status === 404 ? 'Storage not found. Check its name, and that the key may open it.' : `GitHub answered with error ${r.status}.`)
}
const json = async <T>(t: Target, path: string, o?: Parameters<typeof call>[2]) => (await call(t, path, o)).json() as Promise<T>
/** Name that Git gives to a file with this content. */
export async function blobSha(text: string): Promise<string> {
  const body = new TextEncoder().encode(text), head = new TextEncoder().encode(`blob ${body.length}\0`), all = new Uint8Array(head.length + body.length)
  all.set(head); all.set(body, head.length)
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', all))].map(b => b.toString(16).padStart(2, '0')).join('')
}
async function each<T>(list: T[], f: (x: T) => Promise<void>) { let i = 0; await Promise.all(Array.from({ length: 6 }, async () => { while (i < list.length) await f(list[i++]) })) }

/** The storage must be private, because it holds the whole collection. Returns its main branch. */
async function check(t: Target): Promise<string> {
  const r = await json<{ private: boolean; default_branch: string }>(t, '')
  if (!r.private) throw new Error('This GitHub storage is public. Make it private first, then connect again.')
  return r.default_branch || 'main'
}
async function headOf(t: Target, branch: string): Promise<string> {
  const ref = () => json<{ object: { sha: string } }>(t, `/git/ref/heads/${branch}`).then(r => r.object.sha)
  try { return await ref() } catch (e) {
    if (!(e instanceof Http) || (e.status !== 404 && e.status !== 409)) throw e
    // An empty storage has no branch yet. Its first file creates one.
    await call(t, '/contents/README.md', { method: 'PUT', body: { message: 'Start', content: btoa('# Dartsscorer data\n\nWritten by the app. Please do not edit these files by hand.\n') } })
    return ref()
  }
}
const mine = () => toFiles(get())
/** Files whose content differs from what was last agreed. */
function changed(files: Files, base: Base): string[] {
  return [...new Set([...Object.keys(files), ...Object.keys(base)])].filter(p => { const a = files[p] ?? {}, b = base[p] ?? {}; return [...new Set([...Object.keys(a), ...Object.keys(b)])].some(id => !same(a[id], b[id])) })
}
const remember = async () => { await db.write({ put: { prefs: [{ id: 'syncBase', value: known } as db.Doc] } }) }

let branchOf: { repo: string; branch: string } | null = null
async function round(t: Target): Promise<boolean> {
  if (branchOf?.repo !== t.repo) branchOf = { repo: t.repo, branch: await check(t) }
  const { branch } = branchOf, first = known?.repo !== t.repo
  if (first) { await keepCopy(); known = { repo: t.repo, head: '', files: {}, base: {} } }
  const k = known!, head = await headOf(t, branch)
  let tree = ''
  if (head !== k.head) {
    tree = (await json<{ tree: { sha: string } }>(t, `/git/commits/${head}`)).tree.sha
    const list = await json<{ truncated: boolean; tree: { path: string; type: string; sha: string }[] }>(t, `/git/trees/${tree}?recursive=1`)
    if (list.truncated) throw new Error('The online storage is too large to read.')
    const files = Object.fromEntries(list.tree.filter(x => x.type === 'blob' && x.path !== 'README.md').map(x => [x.path, x.sha])), theirs: Files = {}
    if (files[INFO] && files[INFO] !== k.files[INFO] && (await json<{ format: number }>(t, `/git/blobs/${files[INFO]}`, { raw: true })).format > FORMAT) throw new Error('Another device uses a newer version. Restart the app here to update it.')
    await each(Object.keys(files).filter(p => p !== INFO && /^(players|tournaments|matches\/.+|photos\/.+)\.json$/.test(p) && files[p] !== k.files[p]), async p => { theirs[p] = read(await (await call(t, `/git/blobs/${files[p]}`, { raw: true })).text()) })
    for (const p of Object.keys(k.files)) if (!files[p] && k.base[p]) theirs[p] = {}
    await commit(s => reconcile({ players: s.players, comps: s.comps, matches: s.matches, assets: s.assets, lastPlayers: s.settings.lastPlayers }, theirs, k.base))
    const base = { ...k.base }
    for (const [p, recs] of Object.entries(theirs)) if (Object.keys(recs).length) base[p] = toBase(p, recs); else delete base[p]
    known = { repo: t.repo, head, files, base }; await remember()
  }
  const now = mine(), dirty = changed(now, known!.base)
  if (!dirty.length) return true
  if (!tree) tree = (await json<{ tree: { sha: string } }>(t, `/git/commits/${head}`)).tree.sha
  const texts = dirty.map(path => ({ path, text: now[path] ? write(now[path]) : null }))
  if (!known!.files[INFO]) texts.unshift({ path: INFO, text: JSON.stringify({ format: FORMAT, eloScale: 2 }) + '\n' })
  let parent = head
  for (let i = 0; i < texts.length;) {
    const part: typeof texts = []; let size = 0
    while (i < texts.length && (!part.length || size + (texts[i].text?.length ?? 0) < BATCH)) { size += texts[i].text?.length ?? 0; part.push(texts[i++]) }
    const made = await json<{ sha: string }>(t, '/git/trees', { method: 'POST', body: { base_tree: tree, tree: part.map(x => ({ path: x.path, mode: '100644', type: 'blob', ...(x.text === null ? { sha: null } : { content: x.text }) })) } })
    const sha = (await json<{ sha: string }>(t, '/git/commits', { method: 'POST', body: { message: 'Update from the app', tree: made.sha, parents: [parent] } })).sha
    // Without force GitHub refuses if another device was faster. Then everything is fetched and merged again.
    try { await call(t, `/git/refs/heads/${branch}`, { method: 'PATCH', body: { sha, force: false } }) } catch (e) { if (e instanceof Http && (e.status === 422 || e.status === 409)) return false; throw e }
    const files = { ...known!.files }, base = { ...known!.base }
    for (const x of part) if (x.text === null) { delete files[x.path]; delete base[x.path] } else { files[x.path] = await blobSha(x.text); if (now[x.path]) base[x.path] = toBase(x.path, now[x.path]) }
    known = { repo: t.repo, head: sha, files, base }; await remember()
    parent = sha; tree = made.sha
  }
  return true
}

let running: Promise<void> | null = null, again = false
/** Fetches, merges and sends. Calls during a run lead to one more run afterwards. */
export function sync(): Promise<void> {
  if (running) { again = true; return running }
  const t = state.target
  if (!t || !state.on || get().readOnly) return Promise.resolve()
  set({ busy: true })
  running = (async () => {
    try {
      let done = false
      for (let i = 0; i < 6 && !done; i++) done = await round(t)
      if (!done) throw new Error('Another device is saving at the moment. The app tries again later.')
      const at = Date.now(); set({ at, error: undefined }); await keep()
    } catch (e) { set({ error: e instanceof Error ? e.message : String(e) }) }
  })().finally(() => { running = null; set({ busy: false }); if (again) { again = false; later(500) } })
  return running
}
const keep = () => db.write({ put: { prefs: [{ id: 'sync', value: { target: state.target, on: state.on, at: state.at } satisfies Partial<Saved> } as unknown as db.Doc] } })
let timer: ReturnType<typeof setTimeout> | undefined
const later = (ms: number) => { clearTimeout(timer); timer = setTimeout(() => { if (changed(mine(), known?.base ?? {}).length || !known) void sync() }, ms) }

export const cleanRepo = (s: string) => s.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$|\/+$/g, '')
export async function connect(target: Target): Promise<void> {
  if (!/^[\w.-]+\/[\w.-]+$/.test(target.repo)) throw new Error('Enter the storage as owner/name.')
  if (!/^\S{20,}$/.test(target.token)) throw new Error('Paste the whole key.')
  if (get().readOnly) throw new Error('Open in another tab. Read only.')
  branchOf = { repo: target.repo, branch: await check(target) }
  // A new connection always starts with a full merge, so nothing on either side is taken for deleted.
  known = null; set({ target, on: true, error: undefined }); await keep(); await sync()
}
export async function disconnect() { await running; set({ target: undefined, on: false, at: undefined, error: undefined }); known = null; await db.write({ remove: { prefs: ['sync', 'syncBase'] } }) }
/** After a restore the next sync merges everything again. It waits until it is switched on. */
export async function pause() { if (!state.target) return; set({ on: false }); await running; known = null; await keep() }
export async function resume() { set({ on: true }); await keep(); await sync() }

export async function startSync() {
  const prefs = Object.fromEntries((await db.all<{ id: string; value: unknown }>('prefs')).map(x => [x.id, x.value])), s = prefs.sync as Saved | undefined
  known = (prefs.syncBase as Known | undefined) ?? null
  if (s?.target) set({ target: s.target, on: s.on, at: s.at })
  let seen = get()
  subscribe(() => { const n = get(); if (n.players !== seen.players || n.comps !== seen.comps || n.matches !== seen.matches || n.assets !== seen.assets) { seen = n; if (state.on) later(3000) } })
  const fetchNow = () => { if (document.visibilityState === 'visible' && state.on) void sync() }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') fetchNow(); else if (state.on && changed(mine(), known?.base ?? {}).length) void sync() })
  addEventListener('online', fetchNow)
  setInterval(() => { if (!liveMatch(get().matches)) fetchNow() }, 60_000)
  fetchNow()
}
