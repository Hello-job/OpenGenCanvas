import { useContext, useState } from 'react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ChevronDown,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ClipActionsContext, TextPreviewContext, useI18n } from '../../video-editor-context'
import { TextFontFields } from '../text/text-font-fields'
import { TextStyleMenuContent, TextStyleNumber } from '../text/text-style-number'
import { TextColorField } from '../text/text-color-field'
import { editTextBounds } from '../../rendering/draw-text'
import type { TextClip } from '../../types'

export function PreviewTextToolbar({
  clip: display,
  frame,
  available,
  onChange,
}: {
  clip: TextClip
  frame: { width: number; height: number }
  available: { width: number; height: number }
  onChange: (clip: TextClip) => void
}) {
  const actions = useContext(ClipActionsContext)
  // 预览可暂时显示滑动中的颜色、字距和行高。提交时仍与工程原值比较。
  const saved = actions?.doc.clips.find((item) => item.id === display.id)
  const clip = saved?.kind === 'text' ? saved : display
  const { t } = useI18n()
  const preview = useContext(TextPreviewContext)
  const [size, setSize] = useState<string>()
  const box = editTextBounds(display, frame.width, frame.height)
  const w = Math.min(548, available.width)
  const center = box.x + box.width / 2 + (available.width - frame.width) / 2
  const y = box.y + (available.height - frame.height) / 2
  const top = Math.max(0, Math.min(available.height - 44, y >= 54 ? y - 54 : y + box.height + 10))
  const alignIcons = {
    left: AlignLeft,
    center: AlignCenter,
    right: AlignRight,
  }
  const Align = alignIcons[clip.align ?? 'center']
  const props = { clip, onChange, disabled: false }
  const separator = <span className="mx-1 h-5 w-px shrink-0 bg-border-strong" />
  return (
    <div
      role="toolbar"
      data-video-editor-controls
      aria-label={t('videoEditor.textStyle')}
      className="absolute z-10 flex h-11 items-center gap-1 overflow-x-auto rounded-[14px] border border-border bg-surface-raised px-2 text-foreground shadow-dropdown"
      style={{
        width: w,
        left: Math.max(0, Math.min(available.width - w, center - w / 2)),
        top,
      }}
    >
      <TextColorField {...props} compact field="color" alpha="textOpacity" />
      <TextColorField {...props} compact field="strokeColor" alpha="strokeOpacity" />
      {separator}
      <TextFontFields {...props} compact />
      <div className="flex shrink-0 items-center rounded-lg bg-field">
        <Input
          aria-label={t('videoEditor.fontSize')}
          inputMode="numeric"
          className="h-8 w-12 border-0 bg-transparent px-1 text-center text-xs"
          value={size ?? String(clip.fontSize)}
          onChange={(e) => {
            setSize(e.target.value)
            const n = Number(e.target.value)
            preview(
              Number.isFinite(n) && n > 0 ? { ...clip, fontSize: Math.min(500, n) } : undefined,
              'fontSize',
            )
          }}
          onBlur={() => {
            if (size === undefined) return
            preview()
            const n = Number(size)
            if (Number.isFinite(n) && n > 0 && n !== clip.fontSize)
              onChange({ ...clip, fontSize: Math.min(500, n) })
            setSize(undefined)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              preview()
              setSize(undefined)
            }
          }}
        />
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="size-7 p-0" aria-label={t('videoEditor.fontSize')}>
              <ChevronDown className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="max-h-64 min-w-20 overflow-y-auto">
            {[
              12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72, 80, 96, 120, 144, 180, 200,
            ].map((n) => (
              <DropdownMenuItem key={n} onSelect={() => onChange({ ...clip, fontSize: n })}>
                {n}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {separator}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className="h-8 shrink-0 gap-1 px-1"
            aria-label={t('videoEditor.align' + (clip.align ?? 'center'))}
          >
            <Align className="size-4" />
            <ChevronDown className="size-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="min-w-32">
          {(['left', 'center', 'right'] as const).map((align) => {
            const Icon = alignIcons[align]
            return (
              <DropdownMenuItem key={align} onSelect={() => onChange({ ...clip, align })}>
                <Icon />
                {t('videoEditor.align' + align)}
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className="size-8 shrink-0 p-0"
            aria-label={t('videoEditor.typography')}
          >
            <SlidersHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <TextStyleMenuContent className="video-editor flex w-60 flex-col gap-2 p-3">
          <TextStyleNumber
            label="lineHeight"
            value={clip.lineHeight ?? 125}
            placeholder={clip.lineHeight === undefined ? 'Auto' : undefined}
            onClear={() => onChange({ ...clip, lineHeight: undefined })}
            min={50}
            max={300}
            step={1}
            unit="%"
            disabled={false}
            change={(lineHeight) => ({ ...clip, lineHeight })}
            onChange={onChange}
          />
          <TextStyleNumber
            label="letterSpacing"
            value={((clip.letterSpacing ?? 0) / clip.fontSize) * 100}
            min={-5000 / clip.fontSize}
            max={10000 / clip.fontSize}
            step={1}
            unit="%"
            disabled={false}
            change={(percent) => ({
              ...clip,
              letterSpacing: (percent * clip.fontSize) / 100,
            })}
            onChange={onChange}
          />
        </TextStyleMenuContent>
      </DropdownMenu>
      {actions && (
        <>
          {separator}
          <Button
            variant="ghost"
            className="size-8 shrink-0 p-0"
            aria-label={t('videoEditor.delete')}
            onClick={() => actions.removeClips(clip)}
          >
            <Trash2 className="size-4" />
          </Button>
        </>
      )}
    </div>
  )
}
