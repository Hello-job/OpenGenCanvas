import { useContext, useEffect, useRef, useState } from 'react'
import { Textarea } from '@/components/video-editor/components/controls/textarea'
import { useTextChanges, TextPreviewContext, useI18n } from '../../video-editor-context'
import type { TextClip } from '../../types'

export function TextContentField({
  mixed,
  clip,
  onChange,
  disabled,
}: {
  mixed?: boolean
  clip: TextClip
  onChange: (clip: TextClip) => void
  disabled: boolean
}) {
  const { t } = useI18n()
  const { change } = useTextChanges(onChange)
  const preview = useContext(TextPreviewContext)
  const [text, setText] = useState<string>()
  const composing = useRef(false)
  const timeout = useRef<number>(undefined)
  const commit = (value: string) => {
    window.clearTimeout(timeout.current)
    setText(undefined)
    preview()
    if (!disabled && (mixed || value !== clip.text)) change({ ...clip, text: value }, 'text')
  }
  const update = (value: string) => {
    window.clearTimeout(timeout.current)
    setText(value)
    preview({ ...clip, text: value }, 'text')
    if (!composing.current) timeout.current = window.setTimeout(() => commit(value), 200)
  }
  useEffect(
    () => () => {
      window.clearTimeout(timeout.current)
      preview()
    },
    [preview],
  )
  return (
    <Textarea
      aria-label={t('videoEditor.textContent')}
      placeholder={mixed ? t('videoEditor.multipleTextValues') : undefined}
      value={text ?? (mixed ? '' : clip.text)}
      disabled={disabled}
      maxLength={1000}
      rows={2}
      className="block h-16 min-h-16 resize-none rounded-lg border-0 bg-field px-2 py-1.5 text-[0.8125rem] leading-5"
      onChange={(e) => update(e.target.value)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || composing.current) return
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          window.clearTimeout(timeout.current)
          setText(undefined)
          preview()
        } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault()
          e.currentTarget.blur()
        }
      }}
      onCompositionStart={() => {
        composing.current = true
        window.clearTimeout(timeout.current)
      }}
      onCompositionEnd={(e) => {
        composing.current = false
        if (e.currentTarget === e.currentTarget.ownerDocument.activeElement)
          update(e.currentTarget.value)
      }}
      onBlur={(e) => {
        composing.current = false
        if (text !== undefined) commit(e.currentTarget.value)
      }}
    />
  )
}
