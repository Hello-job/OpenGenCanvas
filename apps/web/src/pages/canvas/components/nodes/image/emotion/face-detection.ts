import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'
import type { FaceDetectorResult } from '@mediapipe/tasks-vision'
import type { CanvasFaceBox } from './types'

export type FaceDetectionResult = {
  faces: CanvasFaceBox[]
  width: number
  height: number
  failed: boolean
}

export async function detectEmotionFaces(
  sourceUrl: string,
  signal: AbortSignal,
): Promise<FaceDetectionResult> {
  const response = await sessionFetch(sourceUrl, { signal })
  if (!response.ok) throw new Error('source-image')
  const bitmap = await createImageBitmap(await response.blob())
  const { width, height } = bitmap
  if (signal.aborted) {
    bitmap.close()
    throw new DOMException('Aborted', 'AbortError')
  }
  let worker: Worker
  try {
    worker = new Worker(`${import.meta.env.BASE_URL}mediapipe/face-detector.worker.mjs`, {
      type: 'module',
    })
  } catch {
    bitmap.close()
    return { faces: [], width, height, failed: true }
  }
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      worker.terminate()
    }
    const abort = () => {
      cleanup()
      reject(new DOMException('Aborted', 'AbortError'))
    }
    const failed = () => {
      cleanup()
      resolve({ faces: [], width, height, failed: true })
    }
    const timer = setTimeout(failed, 30_000)
    signal.addEventListener('abort', abort, { once: true })
    worker.onerror = failed
    worker.onmessage = (event: MessageEvent<FaceDetectorResult | { error: true }>) => {
      if ('error' in event.data) {
        failed()
        return
      }
      cleanup()
      const faces = event.data.detections.flatMap<CanvasFaceBox>(
        ({ boundingBox, categories }, index) =>
          boundingBox
            ? [
                {
                  id: `face-${index}`,
                  x: boundingBox.originX,
                  y: boundingBox.originY,
                  width: boundingBox.width,
                  height: boundingBox.height,
                  confidence: categories[0]?.score,
                  source: 'detected',
                },
              ]
            : [],
      )
      resolve({
        faces,
        width,
        height,
        failed: false,
      })
    }
    try {
      worker.postMessage(bitmap, [bitmap])
    } catch {
      bitmap.close()
      failed()
    }
  })
}
