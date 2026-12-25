import { gainToDb } from '../../utils/audio-envelope'
import { needsPixels } from '../../utils/color-grade'
import { audioGain, clipDuration, clipHidden, clipMuted, isMainClip } from '../../utils/timeline'
import type { TransitionSeam } from '../../utils/transition-seams'
import type { EditClip, MediaClip, VideoEditDocument } from '../../types'

const VIDEO_LIMIT = 10

// 隐藏主轨仍提供播放时钟，隐藏画中画也可能需要播放原声。
function needsPlayer(doc: VideoEditDocument, clip: MediaClip) {
  return isMainClip(clip) || !clipHidden(doc, clip) || !clipMuted(doc, clip)
}

export function visualFrameReady(
  media?: HTMLMediaElement | HTMLImageElement,
): media is HTMLVideoElement | HTMLImageElement {
  if (media instanceof HTMLImageElement) return media.complete && media.naturalWidth > 0
  return media instanceof HTMLVideoElement && media.readyState >= 2 && !media.seeking
}

export function previewSources(
  clips: readonly EditClip[],
  seams: TransitionSeam[],
  gradeFrame = false,
) {
  const softwareColor =
    typeof CanvasRenderingContext2D !== 'undefined' &&
    !('filter' in CanvasRenderingContext2D.prototype)
  const participants = new Set(seams.flatMap(({ left, right }) => [left.id, right.id]))
  return clips.flatMap((clip) => {
    if (clip.kind === 'text') return []
    return [
      {
        id: clip.id,
        tag: clip.source.kind === 'image' ? ('img' as const) : clip.kind,
        url: clip.source.url,
        required:
          (gradeFrame && clip.kind === 'video') ||
          needsPixels(clip.colorAdjustment) ||
          (softwareColor && Boolean(clip.colorAdjustment)),
        transition: participants.has(clip.id),
        boost: clip.volume > 1,
      },
    ]
  })
}

export function createPreviewMedia(
  sources: ReturnType<typeof previewSources>,
  repaint: () => void,
  onFailure: () => void,
) {
  const unreadable = new Set<string>()
  let disposed = false
  let failed = false
  const fail = () => {
    if (disposed || failed) return
    failed = true
    onFailure()
  }
  const elements = new Map<string, HTMLMediaElement | HTMLImageElement>()
  const prepared = new Set<string>()
  const pendingPlay = new Set<string>()
  let audio: AudioContext | undefined
  const gains = new Map<string, GainNode>()
  const frameCallbacks = new Map<HTMLVideoElement, number>()
  const videoUrls = new Map(sources.filter((s) => s.tag === 'video').map((s) => [s.id, s.url]))
  const recent = new Set<string>()
  let lastDoc: VideoEditDocument | undefined
  let hiddenPlayers: MediaClip[] = []
  let lastRequired: MediaClip[] = []

  // 有些视频从非零时间戳开始。浏览器定位到最近的可解码帧后，重复请求同一时间会让预览一直等待。
  const requested = new Map<HTMLMediaElement, number>()
  const seek = (media: HTMLMediaElement, position: number, tolerance: number) => {
    if (media.readyState < 1 || media.seeking || requested.get(media) === position) return
    if (Math.abs(media.currentTime - position) <= tolerance) {
      requested.delete(media)
      return
    }
    requested.set(media, position)
    media.currentTime = position
  }

  const watchFrames = (video: HTMLVideoElement) => {
    if (!video.requestVideoFrameCallback) return
    frameCallbacks.set(
      video,
      video.requestVideoFrameCallback(() => {
        if (disposed) return
        if (!video.paused) repaint()
        watchFrames(video)
      }),
    )
  }
  sources.forEach((source) => {
    const media = document.createElement(source.tag)
    media.onerror = fail

    if (media instanceof HTMLImageElement) media.onload = repaint
    else {
      media.preload = 'metadata'
      if (media instanceof HTMLVideoElement) {
        media.playsInline = true
        media.onloadedmetadata = media.onloadeddata = media.onseeked = repaint
      }
    }
    if (source.required || source.transition || source.boost) media.crossOrigin = 'anonymous'
    // 旧素材可能只允许直接展示。仍可用二维画布合成，像素调色则必须有读取权限。
    if ((source.transition || source.boost) && !source.required) {
      media.onerror = () => {
        unreadable.add(source.id)
        media.onerror = fail
        media.removeAttribute('crossorigin')
        media.src = source.url
      }
    }
    if (source.tag !== 'video' || videoUrls.size <= VIDEO_LIMIT) media.src = source.url
    elements.set(source.id, media)
    if (media instanceof HTMLVideoElement) watchFrames(media)
  })

  return {
    elements,
    prepared,
    unreadable,
    retainVideos(doc: VideoEditDocument, visible: MediaClip[], time: number) {
      if (videoUrls.size <= VIDEO_LIMIT) return
      if (lastDoc !== doc)
        hiddenPlayers = doc.clips.filter(
          (c): c is MediaClip =>
            c.kind === 'video' && videoUrls.has(c.id) && clipHidden(doc, c) && needsPlayer(doc, c),
        )
      const required = visible.concat(
        hiddenPlayers.filter((c) => time >= c.start && time < c.start + clipDuration(c)),
      )
      if (
        lastDoc === doc &&
        required.length &&
        required.length === lastRequired.length &&
        required.every((clip, index) => clip === lastRequired[index])
      )
        return
      lastDoc = doc
      lastRequired = required
      // 当前画面、转场两侧和播放所需的片段优先，再保留最近访问和即将经过的镜头。
      const keep = new Set(required.filter((c) => videoUrls.has(c.id)).map((c) => c.id))
      for (const id of keep) {
        recent.delete(id)
        recent.add(id)
      }
      const recentLimit = Math.min(VIDEO_LIMIT, keep.size + 3)
      while (recent.size > recentLimit) recent.delete(recent.values().next().value!)
      for (const id of recent) keep.add(id)
      const videos = doc.clips.filter(
        (c): c is MediaClip =>
          c.kind === 'video' && videoUrls.has(c.id) && needsPlayer(doc, c) && !keep.has(c.id),
      )
      const upcoming = videos.filter((c) => c.start >= time).sort((a, b) => a.start - b.start)
      for (const clip of upcoming) {
        if (keep.size >= VIDEO_LIMIT - 2) break
        keep.add(clip.id)
      }
      const distance = (c: MediaClip) =>
        Math.max(0, c.start - time, time - c.start - clipDuration(c))
      for (const clip of videos.sort((a, b) => distance(a) - distance(b))) {
        if (keep.size >= VIDEO_LIMIT) break
        keep.add(clip.id)
      }
      for (const [id, url] of videoUrls) {
        const video = elements.get(id) as HTMLVideoElement
        if (keep.has(id)) {
          if (!video.hasAttribute('src')) video.src = url
        } else if (video.hasAttribute('src')) {
          video.pause()
          video.preload = 'metadata'
          video.removeAttribute('src')
          video.load()
          requested.delete(video)
          prepared.delete(id)
        }
      }
    },
    sync(
      doc: VideoEditDocument,
      current: number,
      renderTime: number,
      playing: boolean,
      volume: number,
      master: HTMLImageElement | HTMLMediaElement | undefined,
      active: ReadonlyMap<MediaClip, TransitionSeam>,
      scrubbing: boolean,
    ) {
      doc.clips.forEach((clip) => {
        if (clip.kind === 'text') return
        const media = elements.get(clip.id)
        if (!(media instanceof HTMLMediaElement)) return
        // 悬停和拖动只看画面，松开后再对齐独立音轨。
        if (scrubbing && clip.kind === 'audio') {
          if (!media.paused) media.pause()
          prepared.delete(clip.id)
          return
        }
        const visible = renderTime >= clip.start && renderTime < clip.start + clipDuration(clip)
        if (!visible) {
          if (!media.paused) media.pause()
          prepared.delete(clip.id)
          // 切点两侧各占一半，越界的一侧只显示裁剪后的首帧或尾帧。
          const seam = active.get(clip)
          if (seam) {
            media.preload = 'auto'
            media.volume = 0
            const tail = clip.out - Math.min(0.001 * clip.speed, (clip.out - clip.in) / 2)
            const position = clip === seam.left ? tail : clip.in
            seek(media, position, 0.00001)
            return
          }
          // 只预热即将播放的片段，避免一次下载整个工程。
          if (
            clip.kind === 'video' &&
            clip.start > current &&
            clip.start - current <= 1.5 &&
            media.hasAttribute('src') &&
            needsPlayer(doc, clip)
          ) {
            media.preload = 'auto'
            if (clip.in > 0) seek(media, clip.in, 0.01)
          } else requested.delete(media)
          return
        }
        media.preload = 'auto'
        const position = clip.in + (renderTime - clip.start) * clip.speed
        if (media.readyState >= 1 && !media.seeking) {
          const entering = !prepared.has(clip.id)
          const syncLayer =
            (clip.kind === 'audio' || clip.overlay) && Math.abs(media.currentTime - position) > 0.25
          if (entering || !playing || syncLayer) seek(media, position, playing ? 0.015 : 0.00001)
          prepared.add(clip.id)
        }
        if (media.playbackRate !== clip.speed) media.playbackRate = clip.speed
        // 参考播放器把正增益压缩至 1–5 倍，导出仍使用真实分贝倍率。
        const gain = clipMuted(doc, clip) ? 0 : audioGain(clip, current) * volume
        const playback =
          clip.volume > 1 ? (gain / clip.volume) * (1 + gainToDb(clip.volume) / 5) : gain
        let node = gains.get(clip.id)
        if (
          !node &&
          playing &&
          playback > 1 &&
          !unreadable.has(clip.id) &&
          typeof AudioContext !== 'undefined'
        ) {
          audio ??= new AudioContext()
          node = audio.createGain()
          audio.createMediaElementSource(media).connect(node)
          node.connect(audio.destination)
          gains.set(clip.id, node)
          if (audio.state === 'suspended') void audio.resume().catch(fail)
        }
        if (node) {
          media.volume = 1
          node.gain.value = playback
        } else media.volume = Math.min(1, playback)
        const masterWaiting =
          (Boolean(master) && !visualFrameReady(master)) ||
          (master instanceof HTMLVideoElement && master.paused)
        const canPlay =
          playing &&
          media.readyState >= 2 &&
          !media.seeking &&
          !failed &&
          (clip.kind === 'video' || !masterWaiting)
        if (canPlay) requested.delete(media)
        if (canPlay && media.paused && !pendingPlay.has(clip.id)) {
          pendingPlay.add(clip.id)
          void media
            .play()
            .catch((error: unknown) => {
              if (!disposed && !(error instanceof DOMException && error.name === 'AbortError'))
                fail()
            })
            .finally(() => pendingPlay.delete(clip.id))
        }
        if ((!playing || (clip.kind === 'audio' && masterWaiting)) && !media.paused) media.pause()
      })
    },
    dispose() {
      disposed = true
      gains.forEach((node) => node.disconnect())
      void audio?.close()
      frameCallbacks.forEach((id, video) => video.cancelVideoFrameCallback(id))
      elements.forEach((media) => {
        media.onerror = null
        media.removeAttribute('src')
        if (media instanceof HTMLImageElement) media.onload = null
        else {
          media.pause()
          media.onloadedmetadata = media.onloadeddata = media.onseeked = null
          media.load()
        }
      })
    },
  }
}
