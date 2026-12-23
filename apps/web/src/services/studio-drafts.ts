import type { StudioDocument, StudioSaveInput } from '@/types/studio'

export type StudioDraft = {
  key: string
  owner: string
  projectId: string
  pageId: string
  name: string
  document: StudioDocument
  revision: number
  sequence: number
  pending?: { input: StudioSaveInput; sequence: number }
  updatedAt: number
}
const open = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('openmera-studio-drafts', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('drafts', { keyPath: 'key' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
async function transaction<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('drafts', mode),
        request = operation(tx.objectStore('drafts'))
      tx.oncomplete = () => resolve(request.result)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}
export const writeStudioDraft = (draft: StudioDraft) =>
  transaction('readwrite', (store) => store.put(draft))
export async function removeStudioDraft(
  key: string,
  expected?: Pick<StudioDraft, 'sequence' | 'updatedAt'>,
) {
  if (!expected) {
    await transaction('readwrite', (store) => store.delete(key))
    return
  }
  let changed = false
  await transaction('readwrite', (store) => {
    const request = store.get(key) as IDBRequest<StudioDraft | undefined>
    request.onsuccess = () => {
      const current = request.result
      if (!current) return
      changed = current.sequence !== expected.sequence || current.updatedAt !== expected.updatedAt
      if (!changed) store.delete(key)
    }
    return request
  })
  if (changed) throw new Error('草稿已更新，请重新打开项目核对')
}
export async function readStudioDrafts(owner: string, projectId: string) {
  const rows = await transaction<StudioDraft[]>('readonly', (store) => store.getAll())
  return rows
    .filter((row) => row.owner === owner && row.projectId === projectId)
    .sort((a, b) => b.updatedAt - a.updatedAt)
}
