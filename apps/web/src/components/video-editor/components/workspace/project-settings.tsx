import { Fragment, useState } from 'react'
import { Check, Crop, RotateCcw } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/video-editor/components/controls/select'
import { EDIT_FRAME_RATE, nearestResolution, projectSize } from '../../utils/timeline'
import {
  EDIT_ASPECT_RATIOS,
  EDIT_FRAME_RATES,
  EDIT_RESOLUTIONS,
  type VideoEditDocument,
} from '../../types'
import { useI18n } from '../../video-editor-context'

function CustomRatio({
  value,
  disabled,
  onChange,
}: {
  value: { width: number; height: number; pixels?: true }
  disabled: boolean
  onChange: (value: { width: number; height: number }) => void
}) {
  const { t } = useI18n()
  const [draft, setDraft] = useState({
    width: String(value.width),
    height: String(value.height),
  })
  const width = Number(draft.width),
    height = Number(draft.height)
  // 成对提交，避免从 16:9 改为 1920:1080 时短暂生成 1920:9 的超宽画布。
  const valid =
    Number.isInteger(width) &&
    Number.isInteger(height) &&
    width > 0 &&
    height > 0 &&
    (!value.pixels || Math.max(width, height) <= 8192) &&
    Math.max(width, height) * 1080 <= 8192 * Math.min(width, height)
  const labels = value.pixels
    ? { width: 'videoEditor.pixelWidth', height: 'videoEditor.pixelHeight' }
    : { width: 'videoEditor.ratioWidth', height: 'videoEditor.ratioHeight' }
  const commit = () => {
    if (valid && (width !== value.width || height !== value.height)) onChange({ width, height })
  }
  return (
    <>
      <div
        role="presentation"
        className="flex items-center gap-2"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) commit()
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commit()
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            setDraft({
              width: String(value.width),
              height: String(value.height),
            })
          }
        }}
      >
        {(['width', 'height'] as const).map((axis) => (
          <Fragment key={axis}>
            {axis === 'height' && <span aria-hidden="true">{value.pixels ? '×' : '∶'}</span>}
            <Input
              type="number"
              min={1}
              step={1}
              disabled={disabled}
              aria-invalid={!valid}
              aria-label={t(labels[axis])}
              className="h-8 min-w-0 flex-1 text-center tabular-nums"
              value={draft[axis]}
              onChange={(event) => setDraft({ ...draft, [axis]: event.target.value })}
            />
          </Fragment>
        ))}
        <Button
          variant="outline"
          size="icon"
          className="size-8"
          disabled={!valid || disabled}
          aria-label={t('videoEditor.applyRatio')}
          onClick={commit}
        >
          <Check className="size-4" aria-hidden="true" />
        </Button>
      </div>
      {!valid && (
        <p role="alert" className="text-xs text-error">
          {t('videoEditor.invalidRatio')}
        </p>
      )}
    </>
  )
}

const optionClass =
  'h-[75px] min-w-0 flex-col gap-1 rounded-xl border border-border bg-transparent px-1 text-[0.8125rem] font-normal text-foreground hover:bg-field aria-pressed:border-foreground aria-pressed:bg-surface-raised'
export function ProjectSettings({
  doc,
  disabled,
  onCommit,
}: {
  doc: VideoEditDocument
  disabled: boolean
  onCommit: (next: VideoEditDocument) => void
}) {
  const { t } = useI18n()
  const size = projectSize(doc)
  const custom = typeof doc.aspectRatio === 'object' ? doc.aspectRatio : undefined
  const selected =
    doc.aspectRatio ??
    EDIT_ASPECT_RATIOS.find((ratio) => {
      const [w, h] = ratio.split(':').map(Number)
      return Math.abs(size.width - (size.height * w) / h) < 2
    })
  const fields = [
    {
      label: t('videoEditor.exportResolution'),
      value: doc.resolution ?? 1080,
      options: EDIT_RESOLUTIONS,
      suffix: 'P',
      change: (n: number) => {
        const resolution = EDIT_RESOLUTIONS.find((v) => v === n)
        if (resolution) onCommit({ ...doc, resolution })
      },
    },
    {
      label: t('videoEditor.projectFrameRate'),
      value: doc.frameRate ?? EDIT_FRAME_RATE,
      options: EDIT_FRAME_RATES,
      suffix: ' fps',
      change: (n: number) => {
        const frameRate = EDIT_FRAME_RATES.find((v) => v === n)
        if (frameRate) onCommit({ ...doc, frameRate })
      },
    },
  ]
  return (
    <section
      role="presentation"
      data-video-editor-controls
      className="flex h-full min-h-0 flex-col overflow-y-auto bg-surface px-3 pb-3 text-[0.8125rem]/5 text-foreground"
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header className="mb-3 flex h-11 shrink-0 items-center justify-between px-1">
        <h3>{t('videoEditor.projectSettings')}</h3>
        {doc.aspectRatio && (
          <Button
            size="icon"
            variant="ghost"
            className="size-7"
            disabled={disabled}
            aria-label={t('videoEditor.sourceRatio')}
            title={t('videoEditor.sourceRatio')}
            onClick={() => onCommit({ ...doc, aspectRatio: undefined })}
          >
            <RotateCcw className="size-3.5" />
          </Button>
        )}
      </header>
      <div className="grid grid-cols-[minmax(48px,calc(25%_-_2px))_minmax(0,1fr)] items-start gap-x-2 gap-y-3">
        <span className="px-1 py-1.5 text-muted-foreground">{t('videoEditor.projectRatio')}</span>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(54px,1fr))] gap-2">
          {EDIT_ASPECT_RATIOS.map((ratio) => {
            const [w, h] = ratio.split(':').map(Number)
            return (
              <Button
                key={ratio}
                variant="ghost"
                className={optionClass}
                disabled={disabled}
                aria-pressed={selected === ratio}
                onClick={() => {
                  if (doc.aspectRatio !== ratio) onCommit({ ...doc, aspectRatio: ratio })
                }}
              >
                <span aria-hidden className="grid size-[18px] place-items-center">
                  <span
                    className="rounded-[2px] border border-current"
                    style={{
                      width: (14 * w) / Math.max(w, h),
                      height: (14 * h) / Math.max(w, h),
                    }}
                  />
                </span>
                {ratio}
              </Button>
            )
          })}
          <Button
            variant="ghost"
            className={optionClass}
            disabled={disabled}
            aria-pressed={!!custom}
            onClick={() => {
              if (!custom)
                onCommit({
                  ...doc,
                  aspectRatio: { ...size, pixels: true },
                  resolution: nearestResolution(size.width, size.height),
                })
            }}
          >
            <Crop className="size-[18px]" />
            {t('videoEditor.customRatio')}
          </Button>
        </div>
        {custom && (
          <>
            <Select
              disabled={disabled}
              value={custom.pixels ? 'pixels' : 'ratio'}
              onValueChange={(v) =>
                onCommit({
                  ...doc,
                  aspectRatio:
                    v === 'pixels'
                      ? { ...size, pixels: true }
                      : { width: custom.width, height: custom.height },
                  resolution: nearestResolution(size.width, size.height),
                })
              }
            >
              <SelectTrigger
                aria-label={t('videoEditor.customRatio')}
                className="h-8 border-0 bg-transparent px-1 text-muted-foreground"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="video-editor">
                <SelectItem value="pixels">{t('videoEditor.pixelSize')}</SelectItem>
                <SelectItem value="ratio">{t('videoEditor.projectRatio')}</SelectItem>
              </SelectContent>
            </Select>
            <div>
              <CustomRatio
                key={custom.width + 'x' + custom.height}
                value={custom}
                disabled={disabled}
                onChange={(aspectRatio) =>
                  onCommit(
                    custom.pixels
                      ? {
                          ...doc,
                          aspectRatio: { ...aspectRatio, pixels: true },
                          resolution: nearestResolution(aspectRatio.width, aspectRatio.height),
                        }
                      : { ...doc, aspectRatio },
                  )
                }
              />
            </div>
          </>
        )}
        {(custom?.pixels ? fields.slice(1) : fields).map(
          ({ label, value, options, suffix, change }) => (
            <Fragment key={label}>
              <span className="px-1 py-1.5 text-muted-foreground">{label}</span>
              <Select
                disabled={disabled}
                value={String(value)}
                onValueChange={(v) => change(Number(v))}
              >
                <SelectTrigger
                  aria-label={label}
                  className="h-8 rounded-lg border-0 bg-surface-raised px-2 text-[0.8125rem] text-foreground hover:bg-field [&_svg]:size-3"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="video-editor bg-surface-raised text-foreground">
                  {options.map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n}
                      {suffix}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Fragment>
          ),
        )}
      </div>
    </section>
  )
}
