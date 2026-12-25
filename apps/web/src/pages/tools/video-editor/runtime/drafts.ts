import type { VideoEditDocument, VideoEditorSource } from '@/components/video-editor/types'
import { sourceKey } from '@/components/video-editor/hooks/use-connected-sources'

export type ImportedFile = { id: string; kind: VideoEditorSource['kind']; file: File }
export type ProjectDraft = { doc: VideoEditDocument; library: VideoEditorSource[] }
type Draft = ProjectDraft & { files: ImportedFile[] }

// Blob URLs only live for the current page. Both the clips and the auto-import
// history need the same URL when reopening a project, including deleted clips.
export function rebindFiles(
  doc: VideoEditDocument,
  urls: ReadonlyMap<string, string>,
): VideoEditDocument {
  const clips = doc.clips.map((clip) => {
    if (clip.kind === 'text' || !urls.has(clip.source.id)) return clip
    return { ...clip, source: { ...clip.source, url: urls.get(clip.source.id)! } }
  })
  const importedSources = doc.importedSources?.map((key) => {
    const [id] = JSON.parse(key) as [string, string]
    return urls.has(id) ? sourceKey(id, urls.get(id)!) : key
  })
  return { ...doc, clips, importedSources }
}

let connection: Promise<IDBDatabase> | undefined
async function database() {
  if (!connection)
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('opengencanvas-video-editor', 1)
      request.onupgradeneeded = () => {
        request.result.createObjectStore('projects')
        request.result.createObjectStore('files')
      }
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('Database blocked'))
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => {
          db.close()
          connection = undefined
        }
        resolve(db)
      }
    }).catch((e: unknown) => {
      connection = undefined
      throw e
    })
  return connection
}

export async function readDraft(key: string): Promise<Draft | undefined> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['projects', 'files'])
    const project = tx.objectStore('projects').get(key)
    const files = tx.objectStore('files').get(key)
    tx.oncomplete = () =>
      resolve(project.result && { ...project.result, files: files.result ?? [] })
    tx.onabort = () => reject(tx.error)
  })
}

// Keep large Files out of ordinary trim, playback and text updates.
export async function writeDraft(key: string, draft: ProjectDraft, files?: ImportedFile[]) {
  const db = await database()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['projects', 'files'], 'readwrite')
    tx.onabort = () => reject(tx.error)
    tx.oncomplete = () => resolve()
    tx.objectStore('projects').put(draft, key)
    if (files) tx.objectStore('files').put(files, key)
  })
}

export async function clearDraft(key: string) {
  const db = await database()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['projects', 'files'], 'readwrite')
    tx.objectStore('projects').delete(key)
    tx.objectStore('files').delete(key)
    tx.onabort = () => reject(tx.error)
    tx.oncomplete = () => resolve()
  })
}
