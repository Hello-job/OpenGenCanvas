import { previousStoragePrefix } from '@opengencanvas/client/services/browser-storage-upgrade'

type DraftDatabase = 'canvas' | 'studio-drafts' | 'studio-requests'

async function previousRows(name: string, store: string): Promise<unknown[]> {
  const previous = previousStoragePrefix + '-' + name
  if (indexedDB.databases) {
    const databases = await indexedDB.databases()
    if (
      databases.some((db) => db.name === 'opengencanvas-' + name) ||
      !databases.some((db) => db.name === previous)
    )
      return []
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(previous)
    // Browsers without databases() must probe without leaving an empty legacy database.
    request.onupgradeneeded = () => {
      request.transaction?.abort()
      resolve([])
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      try {
        const rows = db.transaction(store).objectStore(store).getAll()
        rows.onsuccess = () => resolve(rows.result)
        rows.onerror = () => reject(rows.error)
      } catch (error) {
        reject(error)
      } finally {
        db.close()
      }
    }
  })
}

// Copy only at first creation. The upgrade transaction commits the store and all
// its rows together, so a second tab or a later reopen cannot revive deleted drafts.
export async function openDraftDatabase(name: DraftDatabase): Promise<IDBDatabase> {
  const store = name === 'studio-requests' ? 'requests' : 'drafts'
  const rows = await previousRows(name, store)
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('opengencanvas-' + name, 1)
    request.onupgradeneeded = () => {
      const drafts = request.result.createObjectStore(store, { keyPath: 'key' })
      for (const row of rows) drafts.add(row)
    }
    request.onsuccess = () => resolve(request.result)
    request.onblocked = () => reject(new Error('本地草稿被其他页面占用'))
    request.onerror = () => reject(new Error('本地草稿无法打开'))
  })
}
