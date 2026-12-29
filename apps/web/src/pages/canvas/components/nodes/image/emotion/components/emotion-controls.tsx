import { lazy, Suspense, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@opengencanvas/ui/components/ui/beui/tabs'
import { imageToolLabel as t } from '@/pages/canvas/components/nodes/image/tool-labels'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { CanvasFaceAdjustments, EmotionPadPosition, FaceAdjustmentTab } from '../types'
import { canvasEmotionPresets, neutralEmotionPreset } from '../utils/presets'
import { gazePresets, mouthPresets } from '../utils/face-adjustments'
import { EmotionPad } from './emotion-pad'
import { FaceFeatureGrid } from './face-feature-grid'

const FaceAdjustmentPreview = lazy(() =>
  import('./face-adjustment-preview').then((module) => ({
    default: module.FaceAdjustmentPreview,
  })),
)
const tabs: FaceAdjustmentTab[] = ['emotion', 'gaze', 'mouth']

export function EmotionControls({
  adjustments,
  disabled,
  onChange,
}: {
  adjustments: CanvasFaceAdjustments
  disabled: boolean
  onChange: (value: CanvasFaceAdjustments) => void
}) {
  const [tab, setTab] = useState<FaceAdjustmentTab>(() => {
    if (adjustments.mouthId) return 'mouth'
    if (adjustments.gazeId) return 'gaze'
    return 'emotion'
  })
  const [previewPosition, setPreviewPosition] = useState<EmotionPadPosition | null>(null)
  const preset =
    canvasEmotionPresets.find((item) => item.id === adjustments.presetId) ?? neutralEmotionPreset
  const emotionActive = preset.id !== neutralEmotionPreset.id
  const gaze = gazePresets.find((item) => item.id === adjustments.gazeId)
  const mouth = mouthPresets.find((item) => item.id === adjustments.mouthId)
  const summaries = [
    {
      id: 'emotion',
      value: emotionActive ? t(preset.labelKey) : t('canvas.emotion.default'),
      active: emotionActive,
    },
    {
      id: 'gaze',
      value: gaze ? t(gaze.labelKey) : t('canvas.emotion.default'),
      active: Boolean(gaze),
    },
    {
      id: 'mouth',
      value: mouth ? t(mouth.labelKey) : t('canvas.emotion.default'),
      active: Boolean(mouth),
    },
  ]
  const current = summaries.find((item) => item.id === tab)!
  const selectTab = (next: FaceAdjustmentTab) => {
    if (disabled || next === tab) return
    if (next === 'emotion' && (gaze || mouth)) {
      onChange({ ...adjustments, gazeId: null, mouthId: null })
    } else if (next !== 'emotion' && emotionActive) {
      onChange({ ...adjustments, presetId: neutralEmotionPreset.id })
    }
    setTab(next)
  }
  const reset = () => {
    if (tab === 'emotion') onChange({ ...adjustments, presetId: neutralEmotionPreset.id })
    if (tab === 'gaze') onChange({ ...adjustments, gazeId: null })
    if (tab === 'mouth') onChange({ ...adjustments, mouthId: null })
  }

  return (
    <div>
      <Tabs
        value={tab}
        variant="segment"
        onValueChange={(value) => selectTab(value as FaceAdjustmentTab)}
      >
        <TabsList
          aria-label={t('canvas.emotion.adjustments')}
          className="grid w-full grid-cols-3 bg-field"
        >
          {tabs.map((value) => {
            return (
              <TabsTrigger
                key={value}
                value={value}
                disabled={disabled}
                aria-label={t(`canvas.emotion.tabs.${value}`)}
                title={t(`canvas.emotion.tabs.${value}`)}
                className="h-9 w-full min-w-0 gap-1 px-1 text-foreground data-[state=inactive]:text-soft"
                indicatorClassName="bg-surface-hover"
              >
                <span className="min-w-0 truncate">{t(`canvas.emotion.tabs.${value}`)}</span>
              </TabsTrigger>
            )
          })}
        </TabsList>
        <TabsContent value={tab} className="mt-3">
          <div className="mb-3 flex min-w-0 items-center gap-2">
            <h3 className="shrink-0 font-medium">{t(`canvas.emotion.tabs.${tab}`)}</h3>
            <span aria-live="polite" className="min-w-0 truncate text-soft">
              {t('canvas.emotion.current', { value: current.value })}
            </span>
            <Button
              variant="outline"
              className="ml-auto h-8 shrink-0 gap-1.5 px-2"
              disabled={disabled || !current.active}
              aria-label={t('canvas.emotion.resetTab', {
                tab: t(`canvas.emotion.tabs.${tab}`),
              })}
              onClick={reset}
            >
              <RotateCcw aria-hidden="true" className="size-3.5" />
              {t('canvas.emotion.reset')}
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
            <div className="aspect-square min-w-0">
              <Suspense
                fallback={
                  <div
                    role="status"
                    className="grid size-full place-items-center rounded-content bg-field text-muted-foreground"
                  >
                    {t('canvas.emotion.loadingPreview')}
                  </div>
                }
              >
                <FaceAdjustmentPreview
                  adjustments={adjustments}
                  tab={tab}
                  position={previewPosition}
                />
              </Suspense>
            </div>
            {tab === 'emotion' ? (
              <EmotionPad
                preset={preset}
                disabled={disabled}
                onChange={(value) => onChange({ ...adjustments, presetId: value.id })}
                onPreviewChange={setPreviewPosition}
              />
            ) : null}
            {tab === 'gaze' ? (
              <FaceFeatureGrid
                kind="gaze"
                presets={gazePresets}
                selectedId={adjustments.gazeId}
                disabled={disabled}
                onChange={(gazeId) => onChange({ ...adjustments, gazeId })}
              />
            ) : null}
            {tab === 'mouth' ? (
              <FaceFeatureGrid
                kind="mouth"
                presets={mouthPresets}
                selectedId={adjustments.mouthId}
                disabled={disabled}
                onChange={(mouthId) => onChange({ ...adjustments, mouthId })}
              />
            ) : null}
          </div>
        </TabsContent>
      </Tabs>
      <div
        className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3"
        data-face-adjustment-summary
      >
        <span className="font-medium">{t('canvas.emotion.adjustments')}</span>
        {summaries.map((item) => (
          <span
            key={item.id}
            data-adjustment={item.id}
            data-active={item.active}
            className={cn(
              'rounded-full border px-2 py-1 text-sm',
              item.active
                ? 'border-border-strong bg-surface-hover text-foreground'
                : 'border-transparent bg-field text-muted-foreground',
            )}
          >
            {t('canvas.emotion.summary', {
              kind: t(`canvas.emotion.kinds.${item.id}`),
              value: item.value,
            })}
          </span>
        ))}
      </div>
    </div>
  )
}
