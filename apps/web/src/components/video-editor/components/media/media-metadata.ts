import type { EditSource } from '../../types'
export function loadEditSource(
  source: Pick<EditSource, 'id' | 'url' | 'label' | 'kind'>,
  signal: AbortSignal,
): Promise<EditSource> {
  return new Promise((resolve, reject) => {
    const media =
      source.kind === 'image' ? document.createElement('img') : document.createElement(source.kind)
    const cleanup = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      media.onerror = null
      media.removeAttribute('src')
      if (media instanceof HTMLImageElement) media.onload = null
      else {
        media.onloadedmetadata = null
        media.load()
      }
    }
    const fail = (error: Error) => {
      cleanup()
      reject(error)
    }
    const abort = () => fail(new DOMException('Aborted', 'AbortError'))
    const timer = setTimeout(() => fail(new Error('Media metadata timed out')), 30000)
    if (media instanceof HTMLImageElement) {
      media.onload = () => {
        const { naturalWidth: width, naturalHeight: height } = media
        cleanup()
        resolve({ ...source, duration: 3, width, height })
      }
    } else {
      media.onloadedmetadata = () => {
        const duration = media.duration
        if (!Number.isFinite(duration) || duration <= 0) return fail(new Error('Invalid duration'))
        const width = media instanceof HTMLVideoElement ? media.videoWidth : 1920
        const height = media instanceof HTMLVideoElement ? media.videoHeight : 1080
        cleanup()
        resolve({ ...source, duration, width, height })
      }
      media.preload = 'metadata'
    }
    media.onerror = () => fail(new Error('Unable to read media'))
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) return abort()
    media.src = source.url
  })
}
