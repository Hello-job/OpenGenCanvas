import { mediaReferenceMessages } from '@/i18n/messages/media-references'
import { useRef, useState } from 'react'
import { videoExampleFile, type VideoExample } from '@opengencanvas/client/lib/video-examples'
import { uploadVideoReference } from '@/lib/video-tool/services/video-tool'
import type { VideoAsset } from '@/types/video-tool'
import { useToolMedia } from './use-tool-media'

type Source = File | VideoExample
export function useVideoInput(scopeId: string, onChange: (v: VideoAsset) => void) {
  const media = useToolMedia()
  const active = useRef(false)
  const attempt = useRef<{ id: string; source: Source; file?: Blob } | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [retryable, setRetryable] = useState(false)
  const [error, setError] = useState('')
  async function upload(source: Source) {
    if (active.current) return
    if (
      source instanceof File &&
      (!source.size ||
        source.size > 64 * 1024 * 1024 ||
        !(/\.mp4$/i.test(source.name) || source.type === 'video/mp4'))
    ) {
      attempt.current = undefined
      setRetryable(false)
      setError(mediaReferenceMessages.invalidVideo)
      return
    }
    if (attempt.current?.source !== source) attempt.current = { id: crypto.randomUUID(), source }
    const work = attempt.current
    active.current = true
    setBusy(true)
    setRetryable(false)
    setError('')
    try {
      if (!work.file) {
        if (source instanceof File) work.file = source
        else {
          const res = await fetch(
            media(`example.video-generator.${source.id}.video`, videoExampleFile(source)),
          )
          if (!res.ok) throw new Error(mediaReferenceMessages.readExampleFailed)
          work.file = await res.blob()
        }
      }
      onChange(await uploadVideoReference(scopeId, work.id, work.file))
      attempt.current = undefined
    } catch (e) {
      setRetryable(true)
      setError(e instanceof Error ? e.message : mediaReferenceMessages.videoUploadFailed)
    } finally {
      active.current = false
      setBusy(false)
    }
  }
  return {
    busy,
    error,
    upload,
    retry: retryable
      ? () => {
          if (attempt.current) void upload(attempt.current.source)
        }
      : undefined,
    clearError: () => {
      setRetryable(false)
      setError('')
      attempt.current = undefined
    },
  }
}
