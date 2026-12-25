import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useI18n } from '../../video-editor-context'
import {
  isMainClip,
  clipDuration,
  clipHidden,
  previewDuration,
  projectSize,
  EDIT_FRAME_RATE,
} from '../../utils/timeline'
import { createPreviewMedia, previewSources, visualFrameReady } from './preview-media'
import { createClipFramePainter } from '../../rendering/draw-clip-frame'
import { drawEditText } from '../../rendering/draw-text'
import { createPreviewTransition } from './preview-transition'
import { transitionSeams, type TransitionSeam } from '../../utils/transition-seams'
import { visualLayers } from '../../utils/timeline-tracks'
import type { ColorClip, MediaClip, TextClip, VideoEditDocument } from '../../types'

function activeTransitions(seams: TransitionSeam[], time: number) {
  const active = new Map<MediaClip, TransitionSeam>()
  for (const seam of seams) {
    const half = seam.right.transition!.duration / 2
    if (time < seam.time - half || time >= seam.time + half) continue
    active.set(seam.left, seam)
    active.set(seam.right, seam)
  }
  return active
}

function createTextPainter(titles: TextClip[], size: { width: number; height: number }) {
  let previous: TextClip[] | undefined
  let last = -Infinity
  return (canvas: HTMLCanvasElement | null, at: number) => {
    if (!canvas) return
    const visible = titles.filter((c) => at >= c.start && at < c.start + c.duration)
    const animated = visible.some((c) => c.wordHighlight || c.animation)
    if (
      previous &&
      visible.length === previous.length &&
      visible.every((c, i) => c === previous?.[i]) &&
      (!animated || at === last)
    )
      return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, size.width, size.height)
    for (const clip of visible) drawEditText(ctx, clip, size.width, size.height, at)
    previous = visible
    last = at
  }
}

export function EditPreview({
  doc,
  time,
  thumbnail = false,
  scrubbing = false,
  seekRequest,
  playing,
  playbackEnd,
  previewMuted = false,
  previewVolume = 1,
  onTime,
  onPlaybackFrame,
  onStop,
  onError,
}: {
  doc: VideoEditDocument
  time: number
  thumbnail?: boolean
  scrubbing?: boolean
  seekRequest?: { time: number }
  playing: boolean
  playbackEnd?: number
  previewMuted?: boolean
  previewVolume?: number
  onTime: (time: number) => void
  onPlaybackFrame?: (time: number) => void
  onStop: () => void
  onError: () => void
}) {
  const { t } = useI18n()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // 文字和选框使用同一工程时间。视频缓冲时仅保留底图，不能把旧文字一起冻结。
  const textRef = useRef<HTMLCanvasElement>(null)
  const { titles, visuals, hasGrades } = useMemo(() => {
    const layers = visualLayers(doc)
    // 仅顶层连续文字可以独立刷新。位于视频或调色层下方的文字须随底图绘制。
    const top = layers.at(-1)
    const titles = top?.kind === 'text' ? top.clips : []
    if (top?.kind === 'text') layers.pop()
    const visuals = layers.flatMap<MediaClip | ColorClip | TextClip>((layer) =>
      layer.kind === 'color' ? layer.grades : layer.clips,
    )
    return {
      titles,
      visuals,
      hasGrades: layers.some((layer) => layer.kind === 'color'),
    }
  }, [doc])
  const size = projectSize(doc)
  if (thumbnail) {
    const scale = Math.min(1, 320 / size.width, 180 / size.height)
    size.width = Math.max(1, Math.round(size.width * scale))
    size.height = Math.max(1, Math.round(size.height * scale))
  }
  const paintText = useMemo(
    () => createTextPainter(titles, { width: size.width, height: size.height }),
    [titles, size.width, size.height],
  )
  const pausedTime = playing
    ? undefined
    : Math.min(time, Math.max(0, previewDuration(doc) - 1 / (doc.frameRate ?? EDIT_FRAME_RATE)))
  useLayoutEffect(() => {
    if (pausedTime !== undefined) paintText(textRef.current, pausedTime)
  }, [pausedTime, paintText])
  const seams = useMemo(
    () => transitionSeams(doc.clips).filter(({ right }) => right.transition),
    [doc.clips],
  )
  const thumbnailTime = thumbnail ? pausedTime : undefined
  const sources = useMemo(() => {
    if (thumbnailTime === undefined) return previewSources(doc.clips, seams, hasGrades)
    // 悬停只为当前画面及转场两侧解码，不加载音轨或预热整个工程。
    const active = activeTransitions(seams, thumbnailTime)
    const visible = doc.clips.filter(
      (c) =>
        c.kind === 'video' &&
        !clipHidden(doc, c) &&
        (active.has(c) || (thumbnailTime >= c.start && thumbnailTime < c.start + clipDuration(c))),
    )
    return previewSources(visible, seams, hasGrades)
  }, [doc, seams, hasGrades, thumbnailTime])
  const mediaKey = useMemo(
    () => JSON.stringify([...sources].sort((a, b) => a.id.localeCompare(b.id))),
    [sources],
  )
  const props = {
    visuals,
    paintText,
    seams,
    sources,
    doc,
    time,
    scrubbing,
    seekRequest,
    playing,
    playbackEnd,
    previewMuted,
    previewVolume,
    onTime,
    onPlaybackFrame,
    onStop,
    onError,
  }
  const render = useRef<FrameRequestCallback | undefined>(undefined)
  const latest = useRef(props)
  useLayoutEffect(() => {
    latest.current = props
  })
  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const drawClipFrame = createClipFramePainter()
    let transition: ReturnType<typeof createPreviewTransition> | undefined
    let newVideoFrame = true
    let gradeCanvasReady = false
    const media = createPreviewMedia(
      latest.current.sources,
      () => {
        newVideoFrame = true
        if (!latest.current.playing) render.current?.(performance.now())
      },
      () => {
        latest.current.onStop()
        latest.current.onError()
      },
    )
    const { elements, prepared, unreadable } = media
    let current = latest.current.time
    let lastReported = current
    let previousSeekRequest = latest.current.seekRequest
    let lastRequested = previousSeekRequest?.time ?? current
    let lastReportAt = 0
    let previousPlaying = latest.current.playing
    let drawnTime = -1
    let drawnInputs: object[] = []
    let drawnWidth = 0,
      drawnHeight = 0
    let stillClock: { id: string; origin: number; at: number } | undefined
    let pendingPausedFrame:
      | {
          doc: VideoEditDocument
          time: number
          from: number
          inputs: object[]
          scrubbing: boolean
          paint: () => void
        }
      | undefined
    render.current = (now) => {
      const state = latest.current
      const doc = state.doc
      const duration = previewDuration(doc)
      const end = Math.min(duration, state.playbackEnd ?? duration)
      const requestedTime = state.seekRequest?.time ?? state.time
      const jumping = requestedTime !== lastRequested || state.seekRequest !== previousSeekRequest
      if (jumping || (state.playing && !previousPlaying)) current = requestedTime
      lastRequested = requestedTime
      previousSeekRequest = state.seekRequest
      if (state.playing && (!previousPlaying || jumping)) {
        prepared.clear()
        stillClock = undefined
      }
      const justPaused = previousPlaying && !state.playing
      if (!state.playing && !justPaused) lastReported = state.time
      previousPlaying = state.playing
      const masterClip = doc.clips.find(
        (c) => isMainClip(c) && current >= c.start && current < c.start + clipDuration(c),
      )
      const master = masterClip && elements.get(masterClip.id)
      if (
        state.playing &&
        (!masterClip || (master instanceof HTMLImageElement && visualFrameReady(master)))
      ) {
        const clockId = masterClip?.id ?? 'gap'
        if (stillClock?.id !== clockId) stillClock = { id: clockId, origin: current, at: now }
        current = Math.min(
          masterClip
            ? masterClip.start + clipDuration(masterClip)
            : (doc.clips.find((c) => isMainClip(c) && c.start > current)?.start ?? duration),
          stillClock.origin + (now - stillClock.at) / 1000,
        )
      } else {
        stillClock = undefined
      }
      // 主视频使用解码时钟。持续按 JS 时钟跳转会打断正常播放。
      if (
        state.playing &&
        masterClip?.kind === 'video' &&
        master instanceof HTMLVideoElement &&
        prepared.has(masterClip.id) &&
        !master.seeking
      ) {
        const decodedTime =
          masterClip.start + Math.max(0, master.currentTime - masterClip.in) / masterClip.speed
        current = Math.max(current, decodedTime)
        if (master.ended) current = masterClip.start + clipDuration(masterClip)
        current = Math.min(duration, masterClip.start + clipDuration(masterClip), current)
      }
      const finished = state.playing && current >= end
      if (finished) current = end
      if (state.playing) state.onPlaybackFrame?.(current)
      const playbackUpdate = state.playing && (now - lastReportAt >= 100 || finished)
      if (justPaused || (playbackUpdate && current !== lastReported)) {
        lastReported = current
        lastReportAt = now
        state.onTime(current)
      }
      if (finished) state.onStop()
      const frameDuration = 1 / (doc.frameRate ?? EDIT_FRAME_RATE)
      const renderTime = Math.min(current, Math.max(0, duration - frameDuration))
      if (state.playing) state.paintText(textRef.current, renderTime)
      const active = activeTransitions(state.seams, renderTime)
      const items = state.visuals.filter((clip) => {
        if (renderTime < clip.start) return false
        if (!('kind' in clip)) return renderTime < clip.start + clip.duration
        return !clipHidden(doc, clip) && renderTime < clip.start + clipDuration(clip)
      })
      const layers = items
        .filter((clip): clip is MediaClip => 'kind' in clip && clip.kind === 'video')
        .map((clip) => {
          const seam = active.get(clip)
          return { left: seam?.left ?? clip, right: seam?.right }
        })
      const visualInputs = layers.flatMap(({ left, right }) => (right ? [left, right] : [left]))
      media.retainVideos(doc, visualInputs, renderTime)
      // 同一转场跨过切点后仍是同一对解码输入，不要中断尚未完成的定位。
      const inputs = items.flatMap<object>((item) => {
        const seam = 'kind' in item && item.kind === 'video' ? active.get(item) : undefined
        return seam ? [seam.left, seam.right] : [item]
      })
      const scrubbing = state.scrubbing && !state.playing
      const animatedText = items.some(
        (c) => 'kind' in c && c.kind === 'text' && (c.animation || c.wordHighlight),
      )
      const pausedVideos = state.playing
        ? []
        : visualInputs
            .map(({ id }) => elements.get(id))
            .filter((element) => element instanceof HTMLVideoElement)
      const seeking = pausedVideos.some((video) => video.seeking)
      const pending = pendingPausedFrame
      const sameComposition =
        !state.playing &&
        pending?.doc === doc &&
        pending.inputs.length === inputs.length &&
        pending.inputs.every((input, index) => input === inputs[index])
      let from = sameComposition ? pending.from : drawnTime
      if (sameComposition && pending.time !== renderTime) {
        if (seeking) return
        // 反向时跳过越过目标的帧。用相邻定位请求判断方向，避免连续回拖时一直等到松手。
        const reversed =
          scrubbing && from >= 0 && (pending.time - from) * (renderTime - pending.time) < 0
        if (pending.scrubbing === scrubbing && !reversed) pending.paint()
        from = pending.time
      }
      // 跨片段时可能仍有视频在响应旧定位，等这一组视频都能接收同一目标后再记录。
      const canTrackSeek =
        (sameComposition && pending.time === renderTime) ||
        (!seeking && pausedVideos.every((video) => video.readyState >= 1))
      media.sync(
        doc,
        current,
        renderTime,
        state.playing && !finished,
        state.previewMuted ? 0 : state.previewVolume,
        master,
        active,
        scrubbing,
      )
      const paint = () => {
        const draw =
          drawnWidth !== canvas.width ||
          drawnHeight !== canvas.height ||
          inputs.length !== drawnInputs.length ||
          inputs.some((v, i) => v !== drawnInputs[i]) ||
          ((!state.playing || finished) && drawnTime !== renderTime) ||
          newVideoFrame ||
          (state.playing &&
            master instanceof HTMLVideoElement &&
            !master.requestVideoFrameCallback) ||
          (state.playing &&
            (animatedText ||
              active.size ||
              layers.some(({ left }) => {
                const media = elements.get(left.id)
                return media instanceof HTMLVideoElement && !media.requestVideoFrameCallback
              })) &&
            renderTime - drawnTime >= frameDuration)
        // 暂停定位时等所有可见图层就绪再清屏，避免画中画闪烁。
        if (
          draw &&
          layers.every(({ left, right }) => {
            if (right)
              return (
                visualFrameReady(elements.get(left.id)) && visualFrameReady(elements.get(right.id))
              )
            return (state.playing && left.overlay) || visualFrameReady(elements.get(left.id))
          })
        ) {
          const w = canvas.width,
            h = canvas.height
          // 旧画布可能画过仅供展示的跨域素材。覆盖像素不会恢复读取权限。
          // 等新素材就绪再重建位图，保留加载期间的画面，连续调色时复用。
          if (items.some((c) => !('kind' in c)) && !gradeCanvasReady) {
            canvas.width = w
            gradeCanvasReady = true
          }
          ctx.fillStyle = 'black'
          ctx.fillRect(0, 0, w, h)
          for (const item of items) {
            if (!('kind' in item)) {
              drawClipFrame.gradeFrame(ctx, item.colorAdjustment)
              continue
            }
            if (item.kind === 'text') {
              drawEditText(ctx, item, w, h, renderTime)
              continue
            }
            const seam = active.get(item)
            const left = seam?.left ?? item
            const right = seam?.right
            const first = elements.get(left.id)
            const second = right && elements.get(right.id)
            if (!visualFrameReady(first)) continue
            if (right?.transition && visualFrameReady(second)) {
              transition ??= createPreviewTransition(drawClipFrame)
              transition.draw(
                ctx,
                left,
                first,
                right,
                second,
                0.5 + (renderTime - right.start) / right.transition.duration,
                !unreadable.has(left.id) && !unreadable.has(right.id),
              )
            } else drawClipFrame(ctx, first, left, w, h)
          }
          drawnInputs = inputs
          drawnWidth = w
          drawnHeight = h
          drawnTime = renderTime
          newVideoFrame = false
        }
      }
      paint()
      pendingPausedFrame =
        canTrackSeek && pausedVideos.some((video) => video.seeking)
          ? { doc, time: renderTime, from, inputs, scrubbing, paint }
          : undefined
    }
    return () => {
      render.current = undefined
      transition?.dispose()
      drawClipFrame.dispose()
      media.dispose()
    }
  }, [mediaKey])
  useEffect(() => {
    if (!playing) return
    const tick = (now: number) => {
      render.current?.(now)
      frame = requestAnimationFrame(tick)
    }
    let frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [mediaKey, playing])
  useEffect(() => {
    // 暂停时直接响应定位与解码事件，后台标签页暂停动画帧也能更新底图。
    if (!playing) render.current?.(performance.now())
  }, [mediaKey, doc, time, scrubbing, seekRequest, playing, previewMuted, previewVolume])
  return (
    <>
      <canvas
        ref={canvasRef}
        width={size.width}
        height={size.height}
        aria-label={t('videoEditor.preview')}
        className="edit-preview-canvas"
        style={{ aspectRatio: `${size.width}/${size.height}` }}
      />
      {titles.length > 0 && (
        <canvas
          ref={textRef}
          width={size.width}
          height={size.height}
          aria-hidden="true"
          className="edit-preview-canvas pointer-events-none absolute inset-0"
        />
      )}
    </>
  )
}
