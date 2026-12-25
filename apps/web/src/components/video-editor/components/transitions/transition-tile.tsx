import { useEffect, useRef, useState } from 'react'
import { TransitionDragPreview } from './transition-drag-preview'
import { Button } from '../controls/drag-button'

import { createTransitionPainter } from '../../rendering/edit-transitions'
import { transitionDragType } from '../../hooks/use-transition-editing'
import type { ClipTransition } from '../../types'
import { useI18n } from '../../video-editor-context'

// 复用已有的两组视频和封面。只给正在预览的卡片解码，避免同时创建 22 个播放器。
const portrait = {
  poster: '/canvas/cinema/drama.webp',
  video: '/canvas/cinema/drama.mp4',
}
const landscape = {
  poster: '/canvas/cinema/action.webp',
  video: '/canvas/cinema/action.mp4',
}

export function TransitionTile({
  kind,
  active,
  disabled,
  onSelect,
  onAdd,
  zoom = 80,
}: {
  kind: ClipTransition['kind']
  active?: boolean
  disabled: boolean
  onSelect: () => void
  onAdd?: () => void
  zoom?: number
}) {
  const { t } = useI18n()
  const label = t(`videoEditor.transition_${kind}`)
  const [preview, setPreview] = useState(false)
  const [drag, setDrag] = useState<{ x: number; y: number; width: number }>()
  const dragImage = useRef<HTMLSpanElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const first = kind === 'dissolve' || kind === 'black' || kind === 'white' ? portrait : landscape
  const second = first === portrait ? landscape : portrait
  useEffect(() => {
    if (!preview || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const layer = document.createElement('canvas')
    layer.width = 320
    layer.height = 180
    const incoming = layer.getContext('2d')!
    const painter = createTransitionPainter()
    const sources = [first, second].map((asset) => {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.src = asset.poster
      const video = document.createElement('video')
      video.crossOrigin = 'anonymous'
      video.muted = true
      video.loop = true
      video.playsInline = true
      video.src = asset.video
      void video.play().catch(() => {
        /* 浏览器阻止自动播放时仍可用封面演示转场。 */
      })
      return { img, video, top: asset === portrait ? 0.12 : 0.7 }
    })
    const draw = (
      context: CanvasRenderingContext2D,
      { img, video, top }: (typeof sources)[number],
    ) => {
      const moving = video.readyState >= 2
      const w = moving ? video.videoWidth : img.naturalWidth,
        h = moving ? video.videoHeight : img.naturalHeight
      if (!w || !h) return false
      const scale = Math.max(320 / w, 180 / h)
      context.drawImage(
        moving ? video : img,
        (320 - w * scale) / 2,
        (180 - h * scale) * top,
        w * scale,
        h * scale,
      )
      return true
    }
    let frame = 0,
      start = 0
    const tick = (now: number) => {
      if (draw(ctx, sources[0]) && draw(incoming, sources[1])) {
        if (!start) start = now
        const progress = Math.max(0, Math.min(1, (((now - start) % 2600) - 300) / 2000))
        painter.draw(ctx, layer, kind, progress)
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      painter.dispose()
      for (const { video } of sources) {
        video.pause()
        video.removeAttribute('src')
        video.load()
      }
    }
  }, [preview, first, second, kind])
  return (
    <div
      className="group/transition relative min-w-0"
      onPointerEnter={(e) => {
        if (e.pointerType !== 'touch' && !disabled) setPreview(true)
      }}
      onPointerLeave={() => setPreview(false)}
      onFocus={(e) => {
        if (e.target.matches(':focus-visible')) setPreview(true)
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setPreview(false)
      }}
    >
      {onAdd && (
        <span
          ref={dragImage}
          aria-hidden="true"
          className="pointer-events-none fixed top-0 left-0 size-px"
        />
      )}
      {drag && (
        <TransitionDragPreview start={drag} poster={first.poster} label={label} zoom={zoom} />
      )}
      <Button
        variant="ghost"
        aria-label={label}
        aria-pressed={active}
        disabled={disabled}
        draggable={Boolean(onAdd) && !disabled}
        onDragStart={(e) => {
          setPreview(false)
          e.stopPropagation()
          setDrag({
            x: e.clientX,
            y: e.clientY,
            width: e.currentTarget.offsetWidth,
          })
          if (dragImage.current) e.dataTransfer.setDragImage(dragImage.current, 0, 0)
          e.dataTransfer.effectAllowed = 'copy'
          e.dataTransfer.setData(transitionDragType, kind)
        }}
        onDragEnd={() => setDrag(undefined)}
        onClick={onSelect}
        className="grid h-auto w-full min-w-0 justify-stretch gap-2 rounded-none bg-transparent p-0 text-left text-[0.8125rem]/5 font-normal text-foreground hover:bg-transparent hover:text-foreground active:bg-transparent"
      >
        <span
          aria-hidden="true"
          className="relative block aspect-video w-full overflow-hidden rounded-2xl border border-border bg-field group-focus-within/transition:border-foreground group-hover/transition:border-foreground group-has-[[aria-pressed=true]]/transition:border-white"
        >
          <img
            src={first.poster}
            style={{
              objectPosition: first === portrait ? 'center 12%' : 'center 70%',
            }}
            loading="lazy"
            decoding="async"
            draggable={false}
            alt=""
            className="absolute inset-0 size-full object-cover"
          />
          {preview && (
            <canvas
              ref={canvas}
              width={320}
              height={180}
              className="pointer-events-none absolute inset-0 size-full"
            />
          )}
        </span>
        <span className="block w-full truncate px-1">{label}</span>
      </Button>
      {onAdd && (
        <Button
          disabled={disabled}
          aria-label={t('videoEditor.addNamedTransition', { name: label })}
          onClick={onAdd}
          className="absolute bottom-10 left-1/2 h-7 min-w-[60px] -translate-x-1/2 rounded-lg bg-foreground px-3.5 text-[0.8125rem] font-normal text-background shadow-sm group-focus-within/transition:pointer-events-auto group-focus-within/transition:opacity-100 group-hover/transition:pointer-events-auto group-hover/transition:opacity-100 hover:bg-foreground/90 [@media(hover:hover)]:pointer-events-none [@media(hover:hover)]:opacity-0"
        >
          {t('videoEditor.addTransition')}
        </Button>
      )}
    </div>
  )
}
