import { useContext, useRef, useState } from 'react'
import { Blend, Contrast, Box, Minus, Plus, RotateCcw, Upload, X } from 'lucide-react'
import { useNotifications } from '@opengencanvas/ui/components/ui/toast-provider'
import { colorDragType } from '../../hooks/use-color-track'
import { builtinGrades } from '../../utils/builtin-grades'
import { GradePresetCard } from './grade-preset-card'
import { Button } from '../controls/drag-button'
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/video-editor/components/controls/dialog'
import { Input } from '@opengencanvas/ui/components/ui/input'
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from '@/components/video-editor/components/controls/tabs'
import { ClipActionsContext, useI18n } from '../../video-editor-context'
import { NEUTRAL_CLIP_COLOR } from '../../utils/clip-appearance'
import { GradeSlider } from './grade-slider'
import { hueBands, type HueBand, type ClipColorAdjustment } from '../../types'

const groups = [
  [
    'basicColor',
    ['exposure', 'contrast', 'highlights', 'shadows', 'temperature', 'tint', 'saturation'],
  ],
  ['texture', ['vignette', 'grain', 'sharpen']],
  ['HSL', ['hue', 'saturation', 'lightness']],
] as const
const hues = [3, 29, 43, 134, 194, 220, 257, 333]

export type GradeUpdate = (previous?: ClipColorAdjustment) => ClipColorAdjustment
type GradeChange = (next?: ClipColorAdjustment, update?: GradeUpdate) => void
export function ClipColorControls({
  value,
  disabled,
  standalone,
  editingLayer = false,
  onAddPreset,
  onPreviewPreset,
  onPreview,
  onChange,
}: {
  value?: ClipColorAdjustment
  disabled: boolean
  standalone: boolean
  editingLayer?: boolean
  onAddPreset?: (name: string, color: ClipColorAdjustment) => void
  onPreviewPreset?: (color?: ClipColorAdjustment) => void
  onPreview: GradeChange
  onChange: GradeChange
}) {
  const { t } = useI18n()
  const toast = useNotifications()
  const session = useContext(ClipActionsContext)
  const presets = session?.doc.colorPresets ?? []
  const [collection, setCollection] = useState(presets.length ? 'mine' : 'builtin')
  const [name, setName] = useState<string | null>(null)
  const [previewPreset, setPreviewPreset] = useState<(typeof presets)[number]>()
  const [rename, setRename] = useState<number>()
  const file = useRef<HTMLInputElement>(null)
  const [loading, setLoading] = useState(false)
  const [tab, setTab] = useState(editingLayer ? 'custom' : 'library')
  const [band, setBand] = useState<HueBand>('red')
  const [section, setSection] = useState('basicColor')
  const scroll = useRef<HTMLDivElement>(null)
  const color = value ?? NEUTRAL_CLIP_COLOR
  const hsl = color.hsl?.[band] ?? { hue: 0, saturation: 0, lightness: 0 }
  const hue = hues[hueBands.indexOf(band)]
  const gradients = {
    hue: `linear-gradient(to right,hsl(${hue - 32} 70% 55%),hsl(${hue + 32} 75% 60%))`,
    saturation: `linear-gradient(to right,#888,hsl(${hue} 100% 50%))`,
    lightness: `linear-gradient(to right,hsl(${hue} 55% 15%),hsl(${hue} 80% 50%),hsl(${hue} 80% 90%))`,
  }
  const changed =
    Object.entries(color).some(
      ([key, n]) => key !== 'hsl' && key !== 'formulaVersion' && key !== 'strength' && Boolean(n),
    ) || Object.values(color.hsl ?? {}).some((v) => v.hue || v.saturation || v.lightness)
  const title = (group: string) => (group === 'HSL' ? group : t('videoEditor.' + group))
  const emptyName = t('videoEditor.blankGrade')
  const blank: ClipColorAdjustment = {
    ...NEUTRAL_CLIP_COLOR,
    formulaVersion: 1,
  }
  const saveLabel = t(rename === undefined ? 'videoEditor.saveGrade' : 'videoEditor.renameGrade')
  const upload = (
    <Button
      variant="ghost"
      disabled={disabled || loading}
      onClick={() => file.current?.click()}
      className="h-8 bg-surface-raised text-[0.8125rem] font-normal"
    >
      <Upload className="size-4" />
      {t('videoEditor.uploadLut')}
    </Button>
  )
  const cancelPresetPreview = () => {
    if (!previewPreset) return
    setPreviewPreset(undefined)
    onPreview()
  }
  const applyLut = (lut: ClipColorAdjustment['lut']) => {
    const update: GradeUpdate = (previous = NEUTRAL_CLIP_COLOR) => ({
      ...previous,
      formulaVersion: 1,
      lut,
    })
    onChange(update(color), update)
  }
  const setIntensity = (intensity: number, change: GradeChange) => {
    const update: GradeUpdate = (previous = NEUTRAL_CLIP_COLOR) =>
      previous.lut ? { ...previous, lut: { ...previous.lut, intensity } } : previous
    change(update(color), update)
  }
  const visiblePresets: ((typeof presets)[number] & { id?: string })[] =
    collection === 'mine' ? presets : builtinGrades
  const cards =
    (!standalone || tab === 'library') &&
    visiblePresets.map((preset, i) => {
      const cover = preset.id
      const key = cover ?? String(i)
      const applied = cover ? value?.lut?.name === preset.name : value === preset.color
      return (
        <GradePresetCard
          key={key}
          dragKey={key}
          name={preset.name}
          color={preset.color}
          disabled={disabled}
          selected={standalone ? previewPreset === preset : applied}
          onSelect={() => {
            if (!standalone) {
              if (cover) applyLut(preset.color.lut)
              else onChange(preset.color)
              return
            }
            const next = previewPreset === preset ? undefined : preset
            setPreviewPreset(next)
            ;(onPreviewPreset ?? onPreview)(next?.color)
          }}
          onAdd={onAddPreset ? () => onAddPreset(preset.name, preset.color) : undefined}
          onRename={
            cover
              ? undefined
              : () => {
                  setRename(i)
                  setName(preset.name)
                }
          }
          onRemove={
            cover || !session
              ? undefined
              : () => {
                  cancelPresetPreview()
                  session.commit({
                    ...session.doc,
                    colorPresets: presets.filter((_, j) => j !== i),
                  })
                }
          }
        />
      )
    })
  const library = (
    <div
      role="presentation"
      className="flex min-h-0 flex-1 flex-col"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && previewPreset) {
          event.preventDefault()
          event.stopPropagation()
          cancelPresetPreview()
        }
      }}
    >
      <div className="flex shrink-0 items-center gap-4 px-4 py-2">
        {(['mine', 'builtin'] as const).map((key) => (
          <Button
            key={key}
            variant="ghost"
            aria-pressed={collection === key}
            className="h-8 px-0 text-[0.8125rem] font-normal text-placeholder hover:bg-transparent hover:text-foreground aria-pressed:text-foreground"
            onClick={() => {
              cancelPresetPreview()
              setCollection(key)
            }}
          >
            {t(key === 'mine' ? 'videoEditor.myGrades' : 'videoEditor.builtinGrades')}
          </Button>
        ))}
        {onAddPreset && (
          <Button
            variant="ghost"
            size="icon"
            className="ml-auto size-8"
            disabled={disabled}
            title={emptyName}
            aria-label={emptyName}
            draggable={!disabled}
            onDragStart={(e) => {
              e.stopPropagation()
              e.dataTransfer.effectAllowed = 'copy'
              e.dataTransfer.setData(colorDragType, 'blank')
            }}
            onClick={() => onAddPreset(emptyName, blank)}
          >
            <Plus />
          </Button>
        )}
      </div>
      <div
        key={collection}
        className="grid min-h-0 grid-cols-2 gap-x-3 gap-y-4 overflow-y-auto px-3 pb-3"
      >
        {standalone && (
          <Button
            variant="ghost"
            disabled={disabled || loading}
            onClick={() => file.current?.click()}
            className="flex h-auto min-w-0 flex-col items-stretch justify-start gap-2 p-0 text-[0.8125rem] font-normal hover:bg-transparent"
          >
            <span className="grid aspect-video place-items-center rounded-2xl border border-border bg-linear-to-br from-white/10 to-white/5 hover:border-white">
              <Plus className="size-8 rounded-lg border border-white/40 p-1.5" />
            </span>
            <span className="truncate px-1 text-left">{t('videoEditor.uploadLut')}</span>
          </Button>
        )}
        {cards}
      </div>
    </div>
  )
  const parameters = (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      {standalone && (
        <div className="mx-4 mt-[22px] grid shrink-0 grid-cols-3 rounded-navigation bg-surface-raised p-[3px]">
          {groups.map(([key], i) => {
            const Icon = [Contrast, Box, Blend][i]
            return (
              <Button
                key={key}
                variant="ghost"
                aria-pressed={section === key}
                className="h-[30px] gap-1 px-1 text-[0.8125rem] font-normal text-muted-foreground hover:bg-surface-hover aria-pressed:bg-background aria-pressed:text-foreground [&_svg]:size-3.5"
                onClick={() => {
                  const target = scroll.current?.querySelector<HTMLDetailsElement>(
                    `[data-grade-group="${key}"]`,
                  )
                  if (!target) return
                  target.open = true
                  target.scrollIntoView({ block: 'start', inline: 'nearest' })
                  setSection(key)
                }}
              >
                <Icon aria-hidden="true" />
                {title(key)}
              </Button>
            )
          })}
        </div>
      )}
      <div
        ref={scroll}
        onScroll={
          standalone
            ? (e) => {
                const el = e.currentTarget
                const top = el.getBoundingClientRect().top
                const current = Array.from(el.querySelectorAll<HTMLElement>('[data-grade-group]'))
                  .reverse()
                  .find((row) => row.getBoundingClientRect().top <= top + 12)
                setSection(
                  el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1
                    ? 'HSL'
                    : (current?.dataset.gradeGroup ?? 'basicColor'),
                )
              }
            : undefined
        }
        className="min-h-0 flex-1 overflow-y-auto px-4 pt-2 pb-3"
      >
        {color.lut && (
          <section className="border-b border-border py-2">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate">{color.lut.name}</span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('videoEditor.removeLut')}
                disabled={disabled}
                onClick={() => applyLut(undefined)}
              >
                <X className="size-4" />
              </Button>
            </div>
            <GradeSlider
              label={t('videoEditor.lutStrength')}
              name={t('videoEditor.lutStrength')}
              min={0}
              value={color.lut.intensity}
              disabled={disabled}
              resetValue={'palette' in color.lut ? 50 : 100}
              onPreview={(n) => (n === null ? onPreview() : setIntensity(n, onPreview))}
              onCommit={(n) => setIntensity(n, onChange)}
            />
          </section>
        )}
        {groups.map(([group, fields]) => (
          <details
            key={group}
            data-grade-group={group}
            open
            className="group/grade border-b border-border py-2 last:border-b-0"
          >
            <summary className="flex h-9 cursor-pointer list-none items-center justify-between text-[0.8125rem] focus-visible:outline-primary">
              {title(group)}
              <Minus className="hidden size-3 group-open/grade:block" />
              <Plus className="size-3 group-open/grade:hidden" />
            </summary>
            {group === 'HSL' && (
              <div className="mb-2 flex flex-wrap justify-between gap-y-1">
                {hueBands.map((key, i) => (
                  <Button
                    key={key}
                    variant="ghost"
                    size="icon"
                    className="size-7 rounded-full p-0"
                    aria-pressed={band === key}
                    aria-label={t('videoEditor.band' + key)}
                    onClick={() => setBand(key)}
                  >
                    <span
                      className="grid size-[26px] place-items-center rounded-full"
                      style={{ backgroundColor: `hsl(${hues[i]} 72% 59%)` }}
                    >
                      {band === key && (
                        <span className="size-[22px] rounded-full border-2 border-surface" />
                      )}
                    </span>
                  </Button>
                ))}
              </div>
            )}
            {group === 'HSL'
              ? fields.map((key) => {
                  const label = t('videoEditor.grade' + key)
                  const next =
                    (n: number): GradeUpdate =>
                    (previous = NEUTRAL_CLIP_COLOR) => ({
                      ...previous,
                      formulaVersion: 1,
                      hsl: {
                        ...previous.hsl,
                        [band]: {
                          hue: 0,
                          saturation: 0,
                          lightness: 0,
                          ...previous.hsl?.[band],
                          [key]: n,
                        },
                      },
                    })
                  return (
                    <GradeSlider
                      key={band + key}
                      label={label}
                      name={`HSL ${t('videoEditor.band' + band)} ${label}`}
                      min={-100}
                      disabled={disabled}
                      value={hsl[key]}
                      gradient={gradients[key]}
                      onPreview={(n) =>
                        n === null ? onPreview() : onPreview(next(n)(color), next(n))
                      }
                      onCommit={(n) => onChange(next(n)(color), next(n))}
                    />
                  )
                })
              : fields.map((key) => {
                  const label = t('videoEditor.grade' + key)
                  const scale = key === 'exposure' ? 50 : 1
                  const next =
                    (n: number): GradeUpdate =>
                    (previous = NEUTRAL_CLIP_COLOR) => ({
                      ...previous,
                      formulaVersion: 1,
                      [key]: n / scale,
                    })
                  return (
                    <GradeSlider
                      key={key}
                      label={label}
                      name={label}
                      min={key === 'grain' || key === 'sharpen' ? 0 : -100}
                      disabled={disabled}
                      value={Number(((color[key] ?? 0) * scale).toFixed(4))}
                      onPreview={(n) =>
                        n === null ? onPreview() : onPreview(next(n)(color), next(n))
                      }
                      onCommit={(n) => onChange(next(n)(color), next(n))}
                    />
                  )
                })}
          </details>
        ))}
        {!standalone && (
          <section className="pt-3">
            <h3 className="text-[0.8125rem]">{t('videoEditor.gradeLibrary')}</h3>
            {library}
          </section>
        )}
      </div>
      <div className="flex shrink-0 gap-2 border-t border-border p-3">
        <Button
          variant="ghost"
          size="icon"
          className="size-9 bg-surface-raised text-foreground hover:bg-surface-hover"
          aria-label={t('videoEditor.resetClipColor')}
          title={t('videoEditor.resetClipColor')}
          disabled={disabled || !changed}
          onClick={() => onChange()}
        >
          <RotateCcw className="size-4" />
        </Button>
        {!standalone && upload}
        {session && (
          <Button
            variant="ghost"
            className="h-9 flex-1 bg-surface-raised text-[0.8125rem] font-normal text-foreground hover:bg-surface-hover"
            disabled={disabled || !changed}
            onClick={() => {
              setRename(undefined)
              setName('')
            }}
          >
            {t('videoEditor.saveGrade')}
          </Button>
        )}
      </div>
    </div>
  )
  const dialogs = (
    <>
      <input
        type="file"
        ref={file}
        hidden
        accept=".cube"
        onChange={async (e) => {
          const input = e.currentTarget,
            selected = input.files?.[0]
          input.value = ''
          if (!selected || disabled) return
          if (
            !/\.cube$/i.test(selected.name) ||
            selected.size > 8 * 1024 * 1024 ||
            !selected.size
          ) {
            toast.error(t('videoEditor.invalidLut'))
            return
          }
          setLoading(true)
          try {
            const [{ importGradeLut }, text] = await Promise.all([
              import('../../utils/import-grade-lut'),
              selected.text(),
            ])
            const lut = importGradeLut(selected.name, text)
            if (!input.isConnected) return
            cancelPresetPreview()
            applyLut(lut)
            setTab('custom')
          } catch {
            toast.error(t('videoEditor.invalidLut'))
          } finally {
            setLoading(false)
          }
        }}
      />
      {session && (
        <Dialog
          open={name !== null}
          onOpenChange={(open) => {
            if (!open) setName(null)
          }}
        >
          <DialogContent
            showOverlay={false}
            aria-describedby={undefined}
            className="video-editor w-80 gap-4 p-5"
            onKeyDown={(e) => e.stopPropagation()}
          >
            <DialogTitle className="text-sm">{saveLabel}</DialogTitle>
            <form
              className="grid gap-4"
              onSubmit={(e) => {
                e.preventDefault()
                if (!name?.trim() || disabled) return
                cancelPresetPreview()
                session.commit({
                  ...session.doc,
                  colorPresets:
                    rename === undefined
                      ? [...presets, { name: name.trim(), color }]
                      : presets.map((p, i) => (i === rename ? { ...p, name: name.trim() } : p)),
                })
                setCollection('mine')
                setName(null)
              }}
            >
              <Input
                aria-label={t('videoEditor.gradeName')}
                placeholder={t('videoEditor.gradeName')}
                value={name ?? ''}
                maxLength={20}
                onChange={(e) => setName(e.target.value)}
              />
              <Button type="submit" disabled={disabled || !name?.trim()}>
                {saveLabel}
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
  if (!standalone)
    return (
      <>
        {parameters}
        {dialogs}
      </>
    )
  return (
    <Tabs
      value={tab}
      onValueChange={(next) => {
        cancelPresetPreview()
        setTab(next)
      }}
      variant="underline"
      className="flex h-full min-h-0 flex-col bg-surface"
    >
      <TabsList className="h-11 shrink-0 border-border px-4">
        <TabsTrigger
          value="library"
          className="min-h-[43px] px-[7px] py-0 text-[0.8125rem]"
          indicatorClassName="bottom-0 bg-white"
        >
          {t('videoEditor.gradeLibrary')}
        </TabsTrigger>
        <TabsTrigger
          value="custom"
          className="min-h-[43px] px-[7px] py-0 text-[0.8125rem]"
          indicatorClassName="bottom-0 bg-white"
        >
          {t('videoEditor.customGrade')}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="custom" className="mt-0 min-h-0 flex-1">
        {parameters}
      </TabsContent>
      <TabsContent value="library" className="mt-0 min-h-0 flex-1 data-[state=active]:flex">
        {tab === 'library' && library}
      </TabsContent>
      {dialogs}
    </Tabs>
  )
}
