// Finished book pages live in IndexedDB on the phone: they are too big for localStorage.
const DB = 'rosi', STORE = 'pages'

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore(STORE)
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
  })
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  return new Promise((res, rej) => {
    const q = fn(db.transaction(STORE, mode).objectStore(STORE))
    q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error)
  })
}

const key = (book: string, src: string) => `${book}|${src.split('/').pop()}`
export const savePage = (book: string, src: string, data: string) => tx('readwrite', (s) => s.put(data, key(book, src)))
export const getPage = (book: string, src: string) => tx<string | undefined>('readonly', (s) => s.get(key(book, src)))
export async function deleteBook(book: string) {
  const keys = await tx<IDBValidKey[]>('readonly', (s) => s.getAllKeys())
  await Promise.all(keys.filter((k) => String(k).startsWith(book + '|')).map((k) => tx('readwrite', (s) => s.delete(k))))
}
