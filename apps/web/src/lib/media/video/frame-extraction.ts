import type { CapturedVideoFrame, VideoFrameKind } from '@/types/video-tools'
import { resolveVideoFrameTime } from '@/lib/media/video/frame'

const VIDEO_EVENT_TIMEOUT_MS = 8_000

function waitForVideoEvent(
  video: HTMLVideoElement,
  eventName: 'loadeddata' | 'seeked',
  signal?: AbortSignal,
) {
  return new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      cleanup()
      reject(new Error('等待视频帧超时'))
    }, VIDEO_EVENT_TIMEOUT_MS)
    const handleEvent = () => {
      cleanup()
      resolve()
    }
    const handleAbort = () => {
      cleanup()
      reject(new DOMException('已取消截帧', 'AbortError'))
    }
    const handleError = () => {
      cleanup()
      reject(new Error('视频读取失败'))
    }
    const cleanup = () => {
      window.clearTimeout(timeout)
      video.removeEventListener(eventName, handleEvent)
      video.removeEventListener('error', handleError)
      signal?.removeEventListener('abort', handleAbort)
    }

    video.addEventListener(eventName, handleEvent, { once: true })
    video.addEventListener('error', handleError, { once: true })
    signal?.addEventListener('abort', handleAbort, { once: true })
    if (signal?.aborted) handleAbort()
  })
}

function canvasToPngBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob)
        return
      }
      reject(new Error('视频帧导出失败'))
    }, 'image/png')
  })
}

export async function captureVideoFrame(
  video: HTMLVideoElement,
  kind: VideoFrameKind,
  signal?: AbortSignal,
): Promise<CapturedVideoFrame> {
  signal?.throwIfAborted()
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
    await waitForVideoEvent(video, 'loadeddata', signal)
  }

  const width = video.videoWidth
  const height = video.videoHeight
  if (width <= 0 || height <= 0) {
    throw new Error('视频尺寸无效，暂时无法截帧')
  }

  const previousTime = video.currentTime
  const wasPaused = video.paused
  const captureTime = resolveVideoFrameTime(kind, previousTime, video.duration)
  video.pause()

  try {
    if (Math.abs(video.currentTime - captureTime) > 0.001) {
      video.currentTime = captureTime
      await waitForVideoEvent(video, 'seeked', signal)
    }

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) {
      throw new Error('浏览器不支持视频截帧')
    }

    try {
      context.drawImage(video, 0, 0, width, height)
      const blob = await canvasToPngBlob(canvas)
      return { blob, width, height, time: captureTime }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'SecurityError') {
        throw new Error('该视频源不允许跨域截帧')
      }
      throw error
    }
  } finally {
    if (Math.abs(video.currentTime - previousTime) > 0.001) {
      video.currentTime = previousTime
    }
    if (!wasPaused) {
      void video.play().catch(() => undefined)
    }
  }
}
