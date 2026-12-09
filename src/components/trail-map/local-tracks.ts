import type { GpxData } from '@/lib/gpx'

/**
 * GPX files a member opened from their own device. They are kept in the browser's own
 * database on this device only: never uploaded, and still there with no signal.
 */
export type LocalFile = { id: string; name: string; data: GpxData; addedAt: string }

const DB = 'cf-map'
const STORE = 'tracks'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = work(db.transaction(STORE, mode).objectStore(STORE))
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  } finally {
    db.close()
  }
}

export async function listLocalFiles(): Promise<LocalFile[]> {
  if (typeof indexedDB === 'undefined') return []
  const all = await run<LocalFile[]>('readonly', (s) => s.getAll())
  return all.sort((a, b) => a.addedAt.localeCompare(b.addedAt))
}

export async function saveLocalFile(name: string, data: GpxData): Promise<LocalFile> {
  const file: LocalFile = { id: `local-${crypto.randomUUID()}`, name, data, addedAt: new Date().toISOString() }
  await run('readwrite', (s) => s.put(file))
  return file
}

export async function removeLocalFile(id: string) {
  await run('readwrite', (s) => s.delete(id))
}
