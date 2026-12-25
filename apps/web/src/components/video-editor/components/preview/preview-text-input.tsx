import { useLayoutEffect, useRef, useState } from 'react'
import { Textarea } from '@/components/video-editor/components/controls/textarea'
import { editTextBounds } from '../../rendering/draw-text'
import type { TextClip } from '../../types'
import { useI18n } from '../../video-editor-context'

export function PreviewTextInput({
  clip,
  width,
  height,
  onFinish,
}: {
  clip: TextClip
  width: number
  height: number
  onFinish: (text?: string) => void
}) {
  const { t } = useI18n()
  const [text, setText] = useState(clip.text)
  const done = useRef(false)
  const field = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    field.current?.focus()
  }, [])
  const finish = (value?: string) => {
    if (done.current) return
    done.current = true
    onFinish(value)
  }
  const box = editTextBounds({ ...clip, text }, width, height)
  const scale = ((height / 1080) * (clip.textScale ?? 100)) / 100
  const fontSize = clip.fontSize * scale
  return (
    <Textarea
      ref={field}
      data-edit-preview-text
      aria-label={t('videoEditor.editPreviewText')}
      maxLength={1000}
      rows={1}
      spellCheck={false}
      value={text}
      className="absolute z-10 min-h-0 resize-none overflow-hidden rounded-none border-0 bg-transparent p-0 outline outline-1 outline-primary focus-visible:bg-transparent"
      style={{
        left: box.x - 1,
        top: box.y,
        width: box.width + 2,
        height: box.height,
        fontSize,
        fontFamily: clip.fontFamily ?? 'sans-serif',
        fontWeight: clip.fontWeight ?? (clip.bold === false ? 400 : 600),
        fontStyle: clip.italic ? 'italic' : 'normal',
        letterSpacing: (clip.letterSpacing ?? 0) * scale,
        lineHeight: (clip.lineHeight ?? 125) / 100,
        textAlign: clip.align ?? 'center',
        color: clip.color,
        backgroundColor: clip.backgroundOpacity
          ? `color-mix(in srgb,${clip.backgroundColor ?? '#000000'} ${clip.backgroundOpacity}%,transparent)`
          : undefined,
        WebkitTextStroke: `${(clip.strokeWidth ?? 0) * scale}px ${clip.strokeColor ?? '#000000'}`,
        paintOrder: 'stroke fill',
        overflowWrap: 'anywhere',
      }}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setText(e.target.value)}
      onBlur={(e) => finish(e.currentTarget.value)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') {
          e.preventDefault()
          finish()
        } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault()
          finish(e.currentTarget.value)
        }
      }}
    />
  )
}
