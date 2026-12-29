import { FieldError } from '@opengencanvas/ui/components/ui/field-error'
import { useId, useState } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import {
  imageSizes,
  translationLanguages,
  targetLabel,
  type AdaptationTarget,
} from '@/lib/image-tool/dedicated-tools'
import { cn } from '@opengencanvas/ui/lib/utils'

export function AdaptationOptions({
  translation,
  targets,
  disabled,
  onChange,
}: {
  translation: boolean
  targets: AdaptationTarget[]
  disabled: boolean
  onChange: (targets: AdaptationTarget[]) => void
}) {
  const sizeErrorId = useId()
  const [expanded, setExpanded] = useState(false)
  const [width, setWidth] = useState('')
  const [height, setHeight] = useState('')
  const widthPx = Number(width),
    heightPx = Number(height)
  const valid =
    [widthPx, heightPx].every((n) => Number.isInteger(n) && n >= 128 && n <= 4096) &&
    widthPx <= 8 * heightPx &&
    heightPx <= 8 * widthPx
  const invalidSize = Boolean(width && height && !valid)
  const sizes: AdaptationTarget[] = imageSizes.map(([w, h]) => ({ width: w, height: h }))
  const custom = targets.filter((t) => !sizes.some((s) => targetLabel(t) === targetLabel(s)))
  const options: AdaptationTarget[] = translation
    ? translationLanguages
        .filter((l, i) => expanded || i < 9 || targets.some((t) => t.language === l))
        .map((language) => ({ language }))
    : [...sizes, ...custom]
  return (
    <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2">{translation ? '目标语言' : '画面尺寸'}</legend>
      <div className="grid grid-cols-2 gap-2">
        {options.map((option, index) => {
          const label = targetLabel(option)
          const active = targets.some((t) => targetLabel(t) === label)
          return (
            <label
              key={label}
              className={cn(
                'flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-line bg-field px-3 py-2',
                active && 'border-selection',
              )}
            >
              <input
                type="checkbox"
                checked={active}
                aria-label={label}
                disabled={!active && targets.length >= 8}
                onChange={() =>
                  onChange(
                    active ? targets.filter((t) => targetLabel(t) !== label) : [...targets, option],
                  )
                }
              />
              <span>
                {!translation && imageSizes[index] && (
                  <span className="block font-medium">{imageSizes[index][2]}</span>
                )}
                {label}
              </span>
            </label>
          )
        })}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? '收起' : translation ? '更多语言' : '自定义尺寸'}
      </Button>
      {!translation && expanded && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-20 flex-1">
            宽度
            <Input
              type="number"
              aria-invalid={invalidSize}
              aria-describedby={invalidSize ? sizeErrorId : undefined}
              min={128}
              max={4096}
              value={width}
              onChange={(e) => setWidth(e.target.value)}
            />
          </label>
          <label className="min-w-20 flex-1">
            高度
            <Input
              type="number"
              aria-invalid={invalidSize}
              aria-describedby={invalidSize ? sizeErrorId : undefined}
              min={128}
              max={4096}
              value={height}
              onChange={(e) => setHeight(e.target.value)}
            />
          </label>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={
              !valid ||
              targets.length >= 8 ||
              targets.some((t) => t.width === widthPx && t.height === heightPx)
            }
            onClick={() => {
              onChange([...targets, { width: widthPx, height: heightPx }])
              setExpanded(false)
            }}
          >
            添加尺寸
          </Button>
          {invalidSize && (
            <FieldError id={sizeErrorId}>
              宽高须为 128 至 4096 的整数，长边最多为短边的 8 倍
            </FieldError>
          )}
        </div>
      )}
    </fieldset>
  )
}
