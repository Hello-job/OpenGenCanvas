import { useRef, useState } from 'react'
import type { components } from '@opengencanvas/contracts'
import { uploadDigitalHumanAudio } from '@/services/api/digital-human'
import { uploadImageToolReference } from '@/lib/image-tool/services/image-tool'
import { avatarImage } from '@opengencanvas/client/lib/tool-media'
import { useToolMedia } from '@/lib/media/hooks/use-tool-media'

type AudioAsset = components['schemas']['AudioAsset']
type ImageAsset = components['schemas']['ImageAsset']
type Source = { id: string; url: string; name: string }
type ImageUpload = { kind: 'image'; file: File } | { kind: 'preset'; cover: string; name: string }
type Upload = ImageUpload | { kind: 'audio'; file: File }
const audioLimit = 16 * 1024 * 1024
const imageLimit = 30 * 1024 * 1024

export function useDigitalHumanMaterials(scopeId: string) {
  const media = useToolMedia()
  const [image, setImage] = useState<Source>()
  const [audio, setAudio] = useState<Source>()
  const [audioMode, setAudioMode] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<{ upload: Upload; requestId: string }>()
  const lock = useRef(false)
  function resetError() {
    setError('')
    setFailed(undefined)
  }
  function pickImage(asset: ImageAsset, name: string) {
    if (
      !['image/png', 'image/jpeg', 'image/webp'].includes(asset.contentType) ||
      asset.byteSize > imageLimit
    ) {
      setError('请选择 30 MiB 以内的 PNG、JPEG 或 WebP 人物图片')
      return false
    }
    setImage({ id: asset.id, url: asset.url, name })
    resetError()
    return true
  }
  function pickAudio(asset: AudioAsset, name: string) {
    if (!['audio/mpeg', 'audio/wav'].includes(asset.contentType) || asset.byteSize > audioLimit) {
      setError('请选择 16 MiB 以内的 MP3 或 WAV 音频')
      return false
    }
    setAudio({ id: asset.id, url: asset.url, name })
    setAudioMode(true)
    resetError()
    return true
  }
  async function upload(source: Upload, requestId: string = crypto.randomUUID()) {
    if (lock.current) return false
    if (
      source.kind === 'audio' &&
      (source.file.size < 1 ||
        source.file.size > audioLimit ||
        !(
          /\.(mp3|wav)$/i.test(source.file.name) ||
          ['audio/mpeg', 'audio/wav', 'audio/x-wav'].includes(source.file.type)
        ))
    ) {
      resetError()
      setError('请选择 16 MiB 以内的 MP3 或 WAV 音频')
      return false
    }
    if (
      source.kind === 'image' &&
      (source.file.size < 1 ||
        source.file.size > imageLimit ||
        !['image/jpeg', 'image/png', 'image/webp'].includes(source.file.type))
    ) {
      resetError()
      setError('请选择 30 MiB 以内的 PNG、JPEG 或 WebP 人物图片')
      return false
    }
    lock.current = true
    setBusy(true)
    resetError()
    try {
      if (source.kind === 'audio') {
        return pickAudio(
          await uploadDigitalHumanAudio(scopeId, requestId, source.file),
          source.file.name,
        )
      }
      let file: File
      if (source.kind === 'preset') {
        const response = await fetch(
          media(`example.digital-human.${source.cover}`, avatarImage(source.cover)),
          {
            credentials: 'same-origin',
          },
        )
        if (!response.ok) throw new Error('人物图片读取失败')
        const blob = await response.blob()
        file = new File([blob], source.cover, { type: blob.type })
      } else file = source.file
      return pickImage(
        await uploadImageToolReference({ scopeId, requestId }, file),
        source.kind === 'preset' ? source.name : file.name,
      )
    } catch (cause) {
      setFailed({ upload: source, requestId })
      setError(cause instanceof Error ? cause.message : '上传失败')
      return false
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return {
    image,
    setImage,
    audio,
    setAudio,
    audioMode,
    setAudioMode,
    error,
    busy,
    failed,
    upload,
    pickImage,
    pickAudio,
    resetError,
  }
}
