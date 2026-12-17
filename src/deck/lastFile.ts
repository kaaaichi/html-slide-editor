const DB_NAME = 'html-slide-editor'
const STORE = 'last-file'
const KEY = 'last'

export type LastFileKind = 'static' | 'playback'

export interface LastFile {
  fileName: string
  kind: LastFileKind
  source: string
  handle?: FileSystemFileHandle
  savedAt: number
}

function open(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function run<T>(factory: IDBFactory, mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open(factory)
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode)
      const request = action(transaction.objectStore(STORE))
      transaction.oncomplete = () => resolve(request.result)
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    db.close()
  }
}

function defaultFactory(): IDBFactory | null {
  return typeof indexedDB === 'undefined' ? null : indexedDB
}

function validLastFile(value: unknown): value is LastFile {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return typeof item.fileName === 'string' && (item.kind === 'static' || item.kind === 'playback') && typeof item.source === 'string' && typeof item.savedAt === 'number'
}

export async function readLastFile(factory = defaultFactory()): Promise<LastFile | null> {
  if (!factory) return null
  try {
    const value = await run<unknown>(factory, 'readonly', (store) => store.get(KEY))
    if (validLastFile(value)) return value
    if (value !== undefined) await clearLastFile(factory)
    return null
  } catch {
    return null
  }
}

export async function writeLastFile(entry: LastFile, factory = defaultFactory()): Promise<void> {
  if (!factory) return
  try {
    await run(factory, 'readwrite', (store) => store.put(entry, KEY))
  } catch {
    // A handle may not be storable in this browser. Keep the copy without the file binding.
    if (!entry.handle) return
    const { handle: _handle, ...copy } = entry
    await run(factory, 'readwrite', (store) => store.put(copy, KEY)).catch(() => {})
  }
}

export async function clearLastFile(factory = defaultFactory()): Promise<void> {
  if (!factory) return
  await run(factory, 'readwrite', (store) => store.delete(KEY)).catch(() => {})
}
