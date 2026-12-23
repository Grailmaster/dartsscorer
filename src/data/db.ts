/** Thin layer over IndexedDB. Every write is one transaction: all of it is saved, or none of it. */
export type StoreName = 'players' | 'comps' | 'matches' | 'assets' | 'prefs' | 'snapshots'
export const STORES: StoreName[] = ['players', 'comps', 'matches', 'assets', 'prefs', 'snapshots']
export type Doc = { id: string }
export interface Change { put?: Partial<Record<StoreName, Doc[]>>; remove?: Partial<Record<StoreName, string[]>>; clear?: StoreName[] }

let db: IDBDatabase | null = null
export function open(name = 'dartsscorer'): Promise<void> {
  return new Promise((ok, fail) => {
    const r = indexedDB.open(name, 1)
    r.onupgradeneeded = () => { for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: 'id' }) }
    r.onsuccess = () => { db = r.result; db.onversionchange = () => db?.close(); ok() }
    r.onerror = () => fail(r.error)
    r.onblocked = () => fail(new Error('Open in another tab.'))
  })
}
export function all<T>(store: StoreName): Promise<T[]> {
  return new Promise((ok, fail) => { const r = db!.transaction(store).objectStore(store).getAll(); r.onsuccess = () => ok(r.result as T[]); r.onerror = () => fail(r.error) })
}
export function write(c: Change): Promise<void> {
  const names = STORES.filter(s => c.put?.[s]?.length || c.remove?.[s]?.length || c.clear?.includes(s))
  if (!names.length) return Promise.resolve()
  return new Promise((ok, fail) => {
    const t = db!.transaction(names, 'readwrite', { durability: 'relaxed' })
    t.oncomplete = () => ok(); t.onerror = () => fail(t.error); t.onabort = () => fail(t.error ?? new Error('Not saved'))
    for (const s of names) {
      const o = t.objectStore(s)
      if (c.clear?.includes(s)) o.clear()
      for (const id of c.remove?.[s] ?? []) o.delete(id)
      for (const d of c.put?.[s] ?? []) o.put(d)
    }
  })
}
