import { loadPropAsset } from '../model-library/prop-loader'
import { getDirectorPropModel } from '../model-library/prop-models'
import { encodeCanvasFrames } from '@/lib/media/video/encode-frames'
import { DIRECTOR_CAPTURE_FPS } from '@/pages/canvas/director/utils/camera-motion-timeline'
import { getDirectorAspectRatioCrop } from '@/pages/canvas/director/utils/aspect-ratio-crop'
import { loadDirectorModel } from '@/pages/canvas/director/model-library/generated-model'
import { getDirectorAspectRatioValue } from '@/pages/canvas/director/utils/aspect-ratio'
import type { DirectorCameraSnapshot } from '../presets/camera-presets'
import { cameraCrop, cameraViewportRatio, type CameraCrop } from '../utils/camera-framing'
import { cameraToWorld, getDirectorCameraWorldTransform } from '../utils/camera-transform'
import type { DirectorAspectRatio, DirectorDeskProject } from '@/types/director'

export type DirectorVideoOptions = {
  cameraId: string
  aspectRatio: DirectorAspectRatio
  resolution: 720 | 1080
  fps: 24 | 25 | 30 | 60 | 120
  start: number
  end: number
}

export type DirectorVideoFrame = {
  cameraId: string
  width: number
  height: number
  camera: DirectorCameraSnapshot
  crop?: CameraCrop
  followTimeline: boolean
  timelineDuration: number
}

export function directorVideoFrame(
  options: DirectorVideoOptions,
  duration: number,
  project: DirectorDeskProject,
  directorCamera: DirectorCameraSnapshot,
): DirectorVideoFrame {
  if (
    !Number.isFinite(options.start) ||
    !Number.isFinite(options.end) ||
    options.start < 0 ||
    options.end <= options.start ||
    options.end > duration
  ) {
    throw new Error('导出范围超出时间轴')
  }
  if (![24, 25, 30, 60, 120].includes(options.fps) || ![720, 1080].includes(options.resolution)) {
    throw new Error('导出尺寸或帧率无效')
  }
  let camera = cameraToWorld(directorCamera, project.scene)
  let crop: CameraCrop | undefined
  const canvas = getDirectorViewportCanvas()
  let ratio = getDirectorAspectRatioValue(options.aspectRatio)
  if (options.cameraId !== 'director' && options.cameraId !== 'timeline') {
    const chosen = project.objects.find(
      (object) => object.id === options.cameraId && object.kind === 'camera',
    )
    if (!chosen) throw new Error('导出机位已删除')
    camera = getDirectorCameraWorldTransform(chosen, project)
    crop = cameraCrop(cameraViewportRatio(canvas), ratio, chosen.framing)
    ratio = crop.frame.width / crop.frame.height
  }
  ratio ??= canvas.width / canvas.height
  if (!ratio || !Number.isFinite(ratio) || ratio <= 0) throw new Error('画面比例无效')
  const short = options.resolution
  return {
    crop,
    width: ratio >= 1 ? 2 * Math.round((short * ratio) / 2) : short,
    height: ratio >= 1 ? short : 2 * Math.round(short / ratio / 2),
    camera,
    cameraId: options.cameraId,
    followTimeline: options.cameraId === 'timeline',
    timelineDuration: duration,
  }
}

export async function waitForDirectorVideoFrame(frame: DirectorVideoFrame, signal: AbortSignal) {
  const deadline = performance.now() + 5000
  while (true) {
    signal.throwIfAborted()
    const canvas = getDirectorViewportCanvas()
    if (canvas.width === frame.width && canvas.height === frame.height) return
    if (performance.now() > deadline) throw new Error('当前设备无法渲染所选分辨率')
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  }
}

export async function waitForDirectorViewportFrame(project?: DirectorDeskProject | null) {
  await Promise.all(
    (project?.objects ?? [])
      .filter((object) => object.visible !== false)
      .map((object) => {
        if (object.kind === 'model') return loadDirectorModel(object)
        if (object.kind !== 'cube') return
        const prop = getDirectorPropModel(object.propModelId)
        if (prop.glbUrl) return loadPropAsset(prop)
      }),
  )
  return new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  })
}

export function captureDirectorViewport(
  fileName = `director-shot-${Date.now()}.png`,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted()
  const canvas = document.querySelector<HTMLCanvasElement>("[data-director-viewport='true'] canvas")
  if (!canvas) {
    return Promise.reject(new Error('Director viewport canvas was not found'))
  }

  const frame = document.querySelector<HTMLElement>(
    "[data-director-viewport='true'] [data-director-aspect-frame='true']",
  )
  const crop = frame
    ? getDirectorAspectRatioCrop({
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
        canvasRect: canvas.getBoundingClientRect(),
        frameRect: frame.getBoundingClientRect(),
      })
    : null
  const captureCanvas = crop ? document.createElement('canvas') : canvas
  if (crop) {
    captureCanvas.width = crop.sourceWidth
    captureCanvas.height = crop.sourceHeight
    const context = captureCanvas.getContext('2d')
    if (!context) {
      return Promise.reject(new Error('Unable to create the capture canvas'))
    }
    context.drawImage(
      canvas,
      crop.sourceX,
      crop.sourceY,
      crop.sourceWidth,
      crop.sourceHeight,
      0,
      0,
      crop.sourceWidth,
      crop.sourceHeight,
    )
  }

  return new Promise<File>((resolve, reject) => {
    captureCanvas.toBlob((blob) => {
      if (signal?.aborted) {
        reject(new DOMException('导出已取消', 'AbortError'))
        return
      }
      if (!blob) {
        reject(new Error('Unable to capture the director viewport'))
        return
      }
      resolve(
        new File([blob], fileName, {
          type: 'image/png',
        }),
      )
    }, 'image/png')
  })
}

const DIRECTOR_VIDEO_MIME_TYPES = [
  'video/mp4;codecs=avc1.42E01E',
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
]

export function resolveDirectorVideoMimeType(isTypeSupported: (mimeType: string) => boolean) {
  return DIRECTOR_VIDEO_MIME_TYPES.find(isTypeSupported)
}

function getDirectorViewportCanvas() {
  const canvas = document.querySelector<HTMLCanvasElement>("[data-director-viewport='true'] canvas")
  if (!canvas) throw new Error('Director viewport canvas was not found')
  return canvas
}

export function isDirectorVideoExportSupported() {
  return (
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    'captureStream' in HTMLCanvasElement.prototype &&
    Boolean(resolveDirectorVideoMimeType((mimeType) => MediaRecorder.isTypeSupported(mimeType)))
  )
}

export async function encodeDirectorViewportVideo(
  options: DirectorVideoOptions,
  signal: AbortSignal,
  seek: (time: number) => void,
) {
  const canvas = getDirectorViewportCanvas()
  const blob = await encodeCanvasFrames({
    canvas,
    format: 'mp4',
    duration: options.end - options.start,
    fps: options.fps,
    signal,
    drawFrame: async (time) => {
      seek(options.start + time)
      await waitForDirectorViewportFrame()
    },
  })
  return new File([blob], `director-motion-${Date.now()}.mp4`, { type: blob.type })
}

export async function recordDirectorViewportVideo({
  fileName = `director-motion-${Date.now()}.mp4`,
  signal,
  onRecordingStarted,
  waitForPlaybackEnd,
  fps = DIRECTOR_CAPTURE_FPS,
}: {
  fileName?: string
  fps?: number
  signal?: AbortSignal
  onRecordingStarted: () => void
  waitForPlaybackEnd: () => Promise<void>
}) {
  if (!isDirectorVideoExportSupported()) {
    throw new Error('Video export is not supported in this browser')
  }

  const canvas = getDirectorViewportCanvas()
  const stream = canvas.captureStream(fps)
  const mimeType = resolveDirectorVideoMimeType((candidate) =>
    MediaRecorder.isTypeSupported(candidate),
  )
  if (!mimeType) {
    stream.getTracks().forEach((track) => track.stop())
    throw new Error('MP4 video export is not supported in this browser')
  }
  let recorder: MediaRecorder
  try {
    recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_000_000 })
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop())
    throw error
  }
  const chunks: Blob[] = []
  const completed = new Promise<File>((resolve, reject) => {
    recorder.addEventListener('dataavailable', (event) => {
      if (event.data.size > 0) chunks.push(event.data)
      if (chunks.reduce((size, b) => size + b.size, 0) > 256 * 1024 * 1024) {
        reject(new Error('视频超过 256 MB'))
        if (recorder.state !== 'inactive') recorder.stop()
      }
    })
    recorder.addEventListener('error', () => {
      reject(new Error('Unable to record the director viewport'))
    })
    recorder.addEventListener('stop', () => {
      const type = recorder.mimeType || mimeType
      resolve(
        new File(chunks, type.includes('webm') ? fileName.replace(/\.mp4$/, '.webm') : fileName, {
          type,
        }),
      )
    })
  })
  void completed.catch(() => {})

  const cancel = () => {
    if (recorder.state !== 'inactive') recorder.stop()
  }
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    signal?.throwIfAborted()
    recorder.addEventListener('start', onRecordingStarted, { once: true })
    recorder.start(250)
    await Promise.race([
      waitForPlaybackEnd(),
      completed.then(() => {
        signal?.throwIfAborted()
        throw new Error('视频录制提前结束')
      }),
    ])
    signal?.throwIfAborted()
    if (recorder.state !== 'inactive') recorder.stop()
    return await completed
  } catch (error) {
    if (recorder.state !== 'inactive') recorder.stop()
    throw error
  } finally {
    signal?.removeEventListener('abort', cancel)
    stream.getTracks().forEach((track) => track.stop())
  }
}
