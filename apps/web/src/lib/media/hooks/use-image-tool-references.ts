import { mediaReferenceMessages } from '@/i18n/messages/media-references'
import { useRef, useState } from 'react'
import { uploadImageToolReference } from '@/lib/image-tool/services/image-tool'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'

type ReferenceUpload = { requestId: string; file: File; replace?: boolean }
type FailedUpload = ReferenceUpload & { error: string }

export function useImageToolReferences(scopeId: string, limit: number) {
  const [assets, setAssets] = useState<ImageAsset[]>([])
  const [failed, setFailed] = useState<FailedUpload[]>([])
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)

  async function upload(items: ReferenceUpload[]) {
    if (lock.current) return
    lock.current = true
    setUploading(true)
    setFailed([])
    setError('')
    try {
      for (const item of items) {
        try {
          const asset = await uploadImageToolReference(
            { scopeId, requestId: item.requestId },
            item.file,
          )
          setAssets((current) =>
            item.replace
              ? [asset]
              : current.some((value) => value.id === asset.id)
                ? current
                : [...current, asset],
          )
        } catch (cause) {
          setFailed((current) => [
            ...current,
            {
              ...item,
              error: cause instanceof Error ? cause.message : mediaReferenceMessages.uploadFailed,
            },
          ])
        }
      }
    } finally {
      lock.current = false
      setUploading(false)
    }
  }

  function addFiles(files: File[]) {
    if (uploading || failed.length) return
    if (files.length + assets.length > limit) {
      setError(mediaReferenceMessages.imageLimit(limit))
      return
    }
    if (
      files.some(
        (file) =>
          file.size > 30 * 1024 * 1024 ||
          !['image/png', 'image/jpeg', 'image/webp'].includes(file.type),
      )
    ) {
      setError(mediaReferenceMessages.invalidImage)
      return
    }
    void upload(files.map((file) => ({ file, requestId: crypto.randomUUID() })))
  }

  function addAsset(asset: ImageAsset) {
    if (lock.current) return
    if (assets.some((item) => item.id === asset.id)) return
    if (assets.length >= limit) {
      setError(mediaReferenceMessages.imageLimit(limit))
      return
    }
    setAssets((current) => [...current, asset])
    setError('')
  }

  return {
    assets,
    failed,
    uploading,
    error,
    addFiles,
    replaceFile: (file: File) => upload([{ requestId: crypto.randomUUID(), file, replace: true }]),
    addAsset,
    replace: (items: ImageAsset[]) => {
      if (lock.current) throw new Error(mediaReferenceMessages.waitBeforeReuse)
      setAssets(items)
      setFailed([])
      setError('')
    },
    remove: (id: string) => setAssets((current) => current.filter((asset) => asset.id !== id)),
    retry: () => void upload(failed),
    dismissFailed: () => setFailed([]),
  }
}
