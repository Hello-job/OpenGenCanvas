import { useEffect, useRef, useState } from 'react'
import { useNotifications } from '@opengencanvas/ui/components/ui/toast-provider'
import { editorCopy as copy } from '@/i18n/messages/video-editor'
import type { VideoEditDocument, VideoEditorSource } from '@/components/video-editor/types'
import {
  readDraft,
  rebindFiles,
  writeDraft,
  type ImportedFile,
  type ProjectDraft,
} from '../runtime/drafts'
import { clearAudioWaveformCache } from '../runtime/audio-waveform.service'

type LocalSource = ImportedFile & VideoEditorSource
type Project = ProjectDraft & { local: LocalSource[]; restored: boolean }
type Status = 'saved' | 'saving' | 'failed' | 'unavailable' | 'ready'

function mediaKind(file: File) {
  const kind = file.type.split('/')[0]
  if (kind === 'video' || kind === 'audio' || kind === 'image') return kind
  if (/\.(mp4|m4v|mov|webm)$/i.test(file.name)) return 'video'
  if (/\.(mp3|m4a|aac|wav|ogg)$/i.test(file.name)) return 'audio'
}

export function useEditorProject(key: string, initial: VideoEditDocument) {
  const [project, setProject] = useState<Project>()
  const [status, setStatus] = useState<Status>('ready')
  const toast = useNotifications()
  const urls = useRef(new Set<string>())
  const written = useRef<LocalSource[]>(undefined)
  const sequence = useRef({ id: 0 })
  function localSource(item: ImportedFile): LocalSource {
    const url = URL.createObjectURL(item.file)
    urls.current.add(url)
    return { ...item, label: item.file.name, url }
  }
  useEffect(() => {
    let active = true
    const owned = urls.current
    const revision = sequence.current
    void readDraft(key)
      .then((draft) => {
        if (!active) return
        const local = draft?.files.map(localSource) ?? []
        written.current = local
        const doc = draft
          ? rebindFiles(draft.doc, new Map(local.map((s) => [s.id, s.url])))
          : initial
        setProject({ local, doc, library: draft?.library ?? [], restored: !!draft })
        setStatus(draft ? 'saved' : 'ready')
      })
      .catch(() => {
        if (!active) return
        setProject({ local: [], doc: initial, library: [], restored: false })
        setStatus('unavailable')
        toast.info(copy.unavailable)
      })
    return () => {
      active = false
      revision.id++
      owned.forEach((url) => URL.revokeObjectURL(url))
      owned.clear()
      clearAudioWaveformCache()
    }
  }, [key, initial, toast])

  function save(next: Project) {
    setProject(next)
    if (status === 'unavailable') return
    const { doc, library, local } = next
    const id = ++sequence.current.id
    const files =
      written.current === local
        ? undefined
        : local.map(({ id, kind, file }) => ({ id, kind, file }))
    setStatus('saving')
    const stable = rebindFiles(doc, new Map(local.map((s) => [s.id, ''])))
    void writeDraft(key, { doc: stable, library }, files)
      .then(() => {
        if (id !== sequence.current.id) return
        written.current = local
        setStatus('saved')
      })
      .catch(() => {
        if (id !== sequence.current.id) return
        setStatus('failed')
        toast.info(copy.failed)
      })
  }

  function importFiles(files: FileList) {
    if (!project || !files.length) return
    const items = Array.from(files).flatMap((file) => {
      const kind = mediaKind(file)
      if (!kind || !file.size) return []
      return [localSource({ id: 'local:' + crypto.randomUUID(), kind, file })]
    })
    if (items.length !== files.length) toast.error(copy.fileError)
    if (items.length) save({ ...project, local: [...project.local, ...items] })
  }
  return { project, status, save, importFiles }
}
