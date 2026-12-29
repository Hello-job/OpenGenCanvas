import { useContext, useRef, useState } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { ColorSpectrum } from '@/components/video-editor/components/controls/color-spectrum'
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { hexToRgb } from '@/components/video-editor/utils/color'
import { TextStyleMenuContent, TextStyleNumber } from './text-style-number'
import type { TextClip } from '../../types'
import { useTextChanges, TextPreviewContext, useI18n } from '../../video-editor-context'

export function TextColorField({
  compact = false,
  clip,
  field,
  alpha,
  disabled,
  onChange,
}: {
  compact?: boolean
  clip: TextClip
  field: 'color' | 'strokeColor' | 'backgroundColor' | 'highlightColor' | 'highlightBackground'
  alpha:
    | 'textOpacity'
    | 'strokeOpacity'
    | 'backgroundOpacity'
    | 'highlightOpacity'
    | 'highlightBackgroundOpacity'
  disabled: boolean
  onChange: (clip: TextClip) => void
}) {
  const { t } = useI18n()
  const { change, mixed, placeholder } = useTextChanges(onChange)
  const preview = useContext(TextPreviewContext)
  const [draft, setDraft] = useState<string>()
  const [hex, setHex] = useState<string>()
  const dragging = useRef(false)
  const original = clip[field] ?? (field === 'highlightColor' ? '#ffffff' : '#000000')
  const color = draft ?? original
  const opacity = clip[alpha] ?? (alpha === 'backgroundOpacity' ? 0 : 100)
  const label = t('videoEditor.' + field)
  const strokeWidth = clip.strokeWidth ?? (clip.textType === 'subtitle' ? clip.fontSize / 12 : 0)
  const withColor = (next: string): TextClip => ({
    ...clip,
    [field]: next,
    ...(field === 'strokeColor' && !strokeWidth && !mixed('strokeWidth') ? { strokeWidth: 1 } : {}),
    ...(field === 'backgroundColor' && !opacity && !mixed(alpha) ? { backgroundOpacity: 100 } : {}),
  })
  const widthControl = field === 'strokeColor' && (
    <TextStyleNumber
      label="strokeWidth"
      value={strokeWidth}
      min={0}
      max={30}
      step={1}
      unit="px"
      disabled={disabled}
      change={(strokeWidth) => ({ ...clip, strokeWidth })}
      onChange={onChange}
    />
  )
  const update = (next: string) => {
    if (
      mixed(field) ||
      next !== original ||
      (field === 'strokeColor' && !strokeWidth) ||
      (field === 'backgroundColor' && !opacity)
    )
      change(withColor(next), field)
  }
  const finish = (cancel: boolean) => {
    dragging.current = false
    if (!cancel && draft) update(draft)
    setDraft(undefined)
    preview()
  }
  const opacityControl = (
    <TextStyleNumber
      label={alpha}
      value={opacity}
      min={0}
      max={100}
      step={1}
      unit="%"
      disabled={disabled}
      change={(n) => ({ ...clip, [alpha]: n })}
      onChange={onChange}
    />
  )
  return (
    <>
      <DropdownMenu
        modal={false}
        onOpenChange={(open) => {
          if (!open) {
            setHex(undefined)
            if (dragging.current) finish(true)
          }
        }}
      >
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            aria-label={label}
            disabled={disabled}
            className={
              compact
                ? 'size-8 shrink-0 rounded-full p-1'
                : 'h-8 w-full gap-2 rounded-lg bg-surface-raised px-2 text-[0.8125rem] font-normal'
            }
          >
            {!compact && (
              <>
                <span className="min-w-0 flex-1 truncate text-left text-muted-foreground">
                  {label}
                </span>
                <span>
                  {!draft && (mixed(field) || mixed(alpha)) ? placeholder : color.toUpperCase()}
                </span>
                {field !== 'backgroundColor' && !mixed(field) && !mixed(alpha) && (
                  <span>{opacity}%</span>
                )}
              </>
            )}
            <span
              className={
                compact
                  ? 'size-5 rounded-full border border-muted-foreground'
                  : 'size-5 rounded border border-border-strong'
              }
              style={{ backgroundColor: color, opacity: opacity / 100 }}
            />
          </Button>
        </DropdownMenuTrigger>
        <TextStyleMenuContent
          side={compact ? 'bottom' : 'left'}
          align="start"
          collisionPadding={8}
          className="video-editor flex max-h-(--radix-dropdown-menu-content-available-height) w-60 max-w-[calc(100vw-16px)] flex-col gap-2 overflow-y-auto p-3"
        >
          <ColorSpectrum
            label={label}
            color={hexToRgb(color)}
            onBeginDrag={() => {
              dragging.current = true
            }}
            onEndDrag={finish}
            onChange={({ r, g, b }) => {
              const next = '#' + [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')
              if (dragging.current) {
                setDraft(next)
                preview(withColor(next), field)
              } else update(next)
            }}
          />
          <Input
            aria-label={label + ' HEX'}
            value={hex ?? color.toUpperCase()}
            disabled={disabled}
            className="h-8 text-[0.8125rem]"
            onChange={(e) => setHex(e.target.value)}
            onBlur={() => {
              if (hex && /^#?[\da-f]{6}$/i.test(hex.trim()))
                update('#' + hex.trim().replace(/^#/, '').toLowerCase())
              setHex(undefined)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                setHex(undefined)
              }
            }}
          />
          {compact && widthControl}
          {opacityControl}
        </TextStyleMenuContent>
      </DropdownMenu>
      {!compact && widthControl}
      {field === 'backgroundColor' && opacityControl}
    </>
  )
}
