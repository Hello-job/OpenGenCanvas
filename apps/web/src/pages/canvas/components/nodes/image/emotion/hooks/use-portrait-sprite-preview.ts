import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { CanvasFaceAdjustments, EmotionPadPosition, FaceAdjustmentTab } from '../types'
import { nearestEmotionPreset, emotionPresetPosition } from '../utils/emotion-pad'
import { gazePresets, mouthPresets } from '../utils/face-adjustments'
import {
  portraitSpriteAtlases,
  portraitSpriteUrl,
  type PortraitSpriteKind,
} from '@/pages/canvas/components/nodes/image/emotion/portrait-sprites'
import { createEmotionSpriteRenderer } from '../emotion-sprite-renderer'
import { createFaceSpriteRenderer } from '../face-sprite-renderer'

export function usePortraitSpritePreview(
  canvas: RefObject<HTMLCanvasElement | null>,
  tab: FaceAdjustmentTab,
  position: EmotionPadPosition,
  { gazeId, mouthId }: CanvasFaceAdjustments,
) {
  const [images, setImages] = useState<Partial<Record<PortraitSpriteKind, HTMLImageElement>>>({})
  const [failed, setFailed] = useState<Partial<Record<PortraitSpriteKind, boolean>>>({})
  const [revision, setRevision] = useState(0)
  const [hasPreview, setHasPreview] = useState(false)
  const emotionRenderer = useRef<{
    image: HTMLImageElement
    draw: ReturnType<typeof createEmotionSpriteRenderer>
  } | null>(null)
  const faceRenderer = useRef<{
    gaze: HTMLImageElement
    mouth: HTMLImageElement | null
    draw: ReturnType<typeof createFaceSpriteRenderer>
  } | null>(null)
  const nearest = emotionPresetPosition(nearestEmotionPreset(position))
  const emotionIndex = nearest.y * 5 + nearest.x
  const gazeIndex = gazeId === null ? 4 : gazePresets.findIndex((item) => item.id === gazeId)
  const mouthIndex = mouthId === null ? null : mouthPresets.findIndex((item) => item.id === mouthId)
  const required: PortraitSpriteKind[] = []
  if (tab === 'emotion') required.push('emotion')
  else {
    required.push('gaze')
    if (mouthId !== null) required.push('mouth')
  }
  let status: 'loading' | 'ready' | 'error' = 'loading'
  if (required.every((kind) => images[kind])) status = 'ready'
  if (required.some((kind) => failed[kind])) status = 'error'

  useEffect(() => {
    setImages({})
    setFailed({})
    // 面板打开时并行预取三张图集；Tab 和预设切换只换帧，不重新加载资源。
    const pending = (Object.keys(portraitSpriteAtlases) as PortraitSpriteKind[]).map((kind) => {
      const image = new Image()
      image.onload = () => {
        const size = portraitSpriteAtlases[kind].size
        if (image.naturalWidth !== size || image.naturalHeight !== size) {
          setFailed((previous) => ({ ...previous, [kind]: true }))
          return
        }
        setImages((previous) => ({ ...previous, [kind]: image }))
      }
      image.onerror = () => setFailed((previous) => ({ ...previous, [kind]: true }))
      image.src = portraitSpriteUrl(kind, revision)
      return image
    })
    return () => {
      for (const image of pending) image.onload = image.onerror = null
    }
  }, [revision])

  useLayoutEffect(() => {
    if (status !== 'ready' || !canvas.current) return
    if (tab === 'emotion') {
      const image = images.emotion!
      if (emotionRenderer.current?.image !== image)
        emotionRenderer.current = {
          image,
          draw: createEmotionSpriteRenderer(image, canvas.current),
        }
      const draw = emotionRenderer.current.draw
      if (!draw) {
        setFailed((previous) => ({ ...previous, emotion: true }))
        return
      }
      draw(emotionIndex)
    } else {
      const gaze = images.gaze!
      const mouth = images.mouth ?? null
      if (faceRenderer.current?.gaze !== gaze || faceRenderer.current.mouth !== mouth)
        faceRenderer.current = {
          gaze,
          mouth,
          draw: createFaceSpriteRenderer(gaze, mouth, canvas.current),
        }
      const draw = faceRenderer.current.draw
      if (!draw) {
        setFailed((previous) => ({ ...previous, gaze: true }))
        return
      }
      draw(gazeIndex, mouthIndex)
    }
    // 同一画布在下一帧绘制前保留上一张有效图，异步资源就绪时不闪空白。
    setHasPreview(true)
  }, [canvas, tab, emotionIndex, gazeIndex, mouthIndex, images, status])

  return { status, hasPreview, retry: () => setRevision((value) => value + 1) }
}
