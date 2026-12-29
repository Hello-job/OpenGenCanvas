import { openDraftDatabase } from './draft-database'
import type { CanvasBatch, CanvasSnapshot } from '@/types/canvas'
export type CanvasJournal = {
  version: 1
  sequence?: number
  key: string
  userId: string
  canvasId: string
  revision: number
  base: CanvasSnapshot
  local: CanvasSnapshot
  pending?: {
    batch: CanvasBatch
    snapshot: CanvasSnapshot
    origin?: 'agent'
    rejected?: boolean
  }
}
let connection: Promise<IDBDatabase> | undefined
function database() {
  if (!connection)
    connection = openDraftDatabase('canvas')
      .then((db) => {
        db.onversionchange = () => {
          db.close()
          connection = undefined
        }
        return db
      })
      .catch((error: unknown) => {
        connection = undefined
        throw error
      })
  return connection
}
export async function readCanvasDraft(key: string): Promise<CanvasJournal | undefined> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('drafts', 'readonly')
    const request = tx.objectStore('drafts').get(key)
    request.onsuccess = () => {
      const data = request.result as CanvasJournal | undefined
      resolve(data?.version === 1 ? data : undefined)
    }
    request.onerror = () => reject(new Error('本地草稿读取失败'))
  })
}
export async function writeCanvasDraft(value: CanvasJournal) {
  const db = await database()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('drafts', 'readwrite')
    tx.objectStore('drafts').put(value)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(new Error('本地草稿保存失败'))
    tx.onabort = () => reject(new Error('本地草稿保存失败'))
  })
}
export async function removeCanvasDraft(key: string, throughSequence?: number) {
  const db = await database()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('drafts', 'readwrite')
    const table = tx.objectStore('drafts')
    if (throughSequence === undefined) table.delete(key)
    else {
      const request = table.get(key)
      request.onsuccess = () => {
        const current = request.result as CanvasJournal | undefined
        if (current && (current.sequence ?? 0) <= throughSequence) table.delete(key)
      }
    }
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(new Error('本地草稿清理失败'))
    tx.onabort = () => reject(new Error('本地草稿清理失败'))
  })
}
