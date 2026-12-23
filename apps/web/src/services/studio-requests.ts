import type { AgentInput } from '@openmera/client/types/agent'

export type StudioRequestDraft = { key: string; input: AgentInput; createdAt: number }
async function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('openmera-studio-requests', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('requests', { keyPath: 'key' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
export async function readStudioRequest(key: string): Promise<StudioRequestDraft | undefined> {
  const db = await database()
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('requests').objectStore('requests').get(key)
      request.onsuccess = () => resolve(request.result as StudioRequestDraft | undefined)
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}
export async function writeStudioRequest(draft: StudioRequestDraft) {
  const db = await database()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('requests', 'readwrite')
      tx.objectStore('requests').put(draft)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}
export async function removeStudioRequest(key: string, requestId: string) {
  const db = await database()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('requests', 'readwrite'),
        store = tx.objectStore('requests'),
        get = store.get(key)
      get.onsuccess = () => {
        if ((get.result as StudioRequestDraft | undefined)?.input.requestId === requestId)
          store.delete(key)
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}
