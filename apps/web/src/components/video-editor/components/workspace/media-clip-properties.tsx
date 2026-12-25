import { useContext, type ReactNode } from 'react'
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/video-editor/components/controls/tabs'
import { dbToGain, gainToDb } from '../../utils/audio-envelope'
import { EditNumberField } from '../controls/edit-number-field'
import { MediaSettingField } from './media-setting-field'
import {
  DEFAULT_CLIP_TRANSFORM,
  MAX_CLIP_SCALE,
  MIN_CLIP_SCALE,
  videoBounds,
} from '../../utils/preview-geometry'
import { clipDuration, MAX_STILL_DURATION, MIN_CLIP_DURATION } from '../../utils/timeline'
import type { MediaClip } from '../../types'
import { updateMediaClips } from '../../utils/media-edits'
import { ClipActionsContext, useI18n } from '../../video-editor-context'

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[min(80px,28%)_minmax(0,1fr)] items-start gap-2.5">
      <span className="flex min-h-8 items-center pl-1 font-medium text-muted-foreground">
        {label}
      </span>
      <div className="flex min-w-0 flex-col gap-3">{children}</div>
    </div>
  )
}

export function MediaClipProperties({
  clip,
  selection,
  timelineDuration,
  projectWidth,
  projectHeight,
  colorControls,
  disabled,
  onChange,
}: {
  clip: MediaClip
  selection?: MediaClip[]
  timelineDuration: number
  projectWidth: number
  projectHeight: number
  colorControls: ReactNode
  disabled: boolean
  onChange: (clip: MediaClip) => void
}) {
  const { t } = useI18n()
  const name = (key: string) => t('videoEditor.' + key)
  const session = useContext(ClipActionsContext)
  const items = selection ?? [clip]
  const still = items.some((c) => c.source.kind === 'image')
  const field = (
    label: string,
    read: (c: MediaClip) => number,
    write: (c: MediaClip, n: number) => MediaClip | undefined,
    options: {
      min?: number
      max?: number
      prefix?: string
      suffix?: string
      signed?: boolean
      logarithmic?: boolean
    } = {},
  ) => {
    const value = read(clip)
    const mixed = items.some((c) => Math.abs(read(c) - value) > 1e-6)
    return (
      <MediaSettingField
        key={label}
        label={name(label)}
        value={value}
        mixed={mixed ? name('multipleTextValues') : undefined}
        {...options}
        disabled={disabled || (options.min ?? -Infinity) > (options.max ?? Infinity)}
        onChange={(n) => {
          const updates: MediaClip[] = []
          for (const item of items) {
            const next = write(item, n)
            if (!next) return
            updates.push(next)
          }
          if (selection && session) session.commit(updateMediaClips(session.doc, updates))
          else onChange(updates[0])
        }}
      />
    )
  }
  const minSpeed = 1 / 16
  const maxSpeed = Math.min(16, ...items.map((c) => (c.out - c.in) / MIN_CLIP_DURATION))
  const speedFields = (
    <Row label={name(still ? 'duration' : 'speedSection')}>
      {!still &&
        field(
          'speed',
          (c) => c.speed,
          (c, speed) => ({ ...c, speed }),
          { suffix: 'x', min: minSpeed, max: maxSpeed, logarithmic: true },
        )}
      {field(
        'duration',
        clipDuration,
        (c, n) =>
          c.source.kind === 'image'
            ? { ...c, out: c.in + n * c.speed }
            : { ...c, speed: (c.out - c.in) / n },
        {
          suffix: 's',
          min: Math.max(
            MIN_CLIP_DURATION,
            ...items.filter((c) => c.source.kind !== 'image').map((c) => (c.out - c.in) / 16),
          ),
          max: Math.min(
            ...items.map((c) =>
              c.source.kind === 'image' ? MAX_STILL_DURATION : (c.out - c.in) / minSpeed,
            ),
          ),
        },
      )}
    </Row>
  )
  const audioFields = (
    <>
      <Row label={name('volumeSection')}>
        {field(
          'gain',
          (c) => gainToDb(c.volume),
          (c, db) => ({ ...c, volume: dbToGain(db) }),
          { suffix: 'dB', signed: clip.kind === 'audio', min: -60, max: 20 },
        )}
      </Row>
      <Row label={name('fadeSection')}>
        {(['fadeIn', 'fadeOut'] as const).map((key) =>
          field(
            key,
            (c) => Math.min(clipDuration(c), c[key]),
            (c, n) => ({ ...c, [key]: n }),
            {
              suffix: 's',
              min: 0,
              max: Math.max(
                0,
                Math.min(
                  ...items.map((c) => clipDuration(c) - c[key === 'fadeIn' ? 'fadeOut' : 'fadeIn']),
                ),
              ),
            },
          ),
        )}
      </Row>
    </>
  )
  // 裁剪按素材时间设置入点和出点，不改变播放倍速。
  const trimFields = !selection && (!still || clip.overlay) && (
    <details>
      <summary className="cursor-pointer py-1 text-muted-foreground hover:text-foreground">
        {name('trimSection')}
      </summary>
      <div className="mt-2 flex flex-col gap-2">
        {(clip.kind === 'audio' || clip.overlay) && (
          <EditNumberField
            label="start"
            value={clip.start}
            min={0}
            max={36000}
            sliderMax={Math.max(10, timelineDuration)}
            disabled={disabled}
            step={0.01}
            unit="s"
            onChange={(start) => onChange({ ...clip, start })}
          />
        )}
        {!still && (
          <>
            <EditNumberField
              label="trimIn"
              value={clip.in}
              min={0}
              max={clip.out - MIN_CLIP_DURATION * clip.speed}
              disabled={disabled}
              step={0.01}
              unit="s"
              onChange={(value) => onChange({ ...clip, in: value })}
            />
            <EditNumberField
              label="trimOut"
              value={clip.out}
              min={clip.in + MIN_CLIP_DURATION * clip.speed}
              max={clip.source.duration}
              disabled={disabled}
              step={0.01}
              unit="s"
              onChange={(out) => onChange({ ...clip, out })}
            />
          </>
        )}
      </div>
    </details>
  )
  const contentClass =
    'mt-0 flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3 text-[0.8125rem]/5 [&[hidden]]:hidden'
  if (clip.kind === 'audio')
    return (
      <div className={'edit-media-tabs ' + contentClass}>
        {speedFields}
        {audioFields}
        {trimFields}
      </div>
    )
  const dimensions = (c: MediaClip) => videoBounds(c, projectWidth, projectHeight)
  const tabs = [
    ['visual', still ? 'image' : 'video'],
    ...(!still ? [['audio', 'audio']] : []),
    ['color', 'clipColor'],
    ['speed', still ? 'duration' : 'speedSection'],
  ]
  return (
    <Tabs
      defaultValue="visual"
      variant="segment"
      animateContent={false}
      className="edit-media-tabs flex h-full min-h-0 flex-col"
    >
      <TabsList
        aria-label={name('clipPropertyTabs')}
        className="mx-2.5 mt-2.5 mb-2 grid h-9 shrink-0 auto-cols-fr grid-flow-col gap-0.5 rounded-xl bg-surface-raised p-0.5"
      >
        {tabs.map(([value, label]) => (
          <TabsTrigger
            key={value}
            value={value}
            className="h-8 w-full min-w-0 justify-center rounded-[10px] px-1 text-[0.8125rem]/5 font-normal text-muted-foreground hover:text-foreground aria-selected:text-foreground"
            indicatorClassName="rounded-[10px] border border-border bg-background"
          >
            {name(label)}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value="visual" tabIndex={-1} className={contentClass}>
        <Row label={name('clipPosition')}>
          <div className="flex gap-2">
            {(['x', 'y'] as const).map((axis) => {
              const size = axis === 'x' ? projectWidth : projectHeight
              return field(
                axis === 'x' ? 'clipPositionX' : 'clipPositionY',
                (c) => ((c.transform ?? DEFAULT_CLIP_TRANSFORM)[axis] - 0.5) * size,
                (c, n) => ({
                  ...c,
                  transform: {
                    ...(c.transform ?? DEFAULT_CLIP_TRANSFORM),
                    [axis]: 0.5 + n / size,
                  },
                }),
                { prefix: axis.toUpperCase() },
              )
            })}
          </div>
        </Row>
        <Row label={name('clipSize')}>
          <div className="flex gap-2">
            {(['width', 'height'] as const).map((axis) =>
              field(
                axis === 'width' ? 'clipWidth' : 'clipHeight',
                (c) => dimensions(c)[axis],
                (c, n) => {
                  const t = c.transform ?? DEFAULT_CLIP_TRANSFORM
                  const factor = n / dimensions(c)[axis],
                    scale = t.scale * factor,
                    scaleY = (c.transform?.scaleY ?? t.scale) * factor
                  if (
                    Math.min(scale, scaleY) < MIN_CLIP_SCALE ||
                    Math.max(scale, scaleY) > MAX_CLIP_SCALE
                  )
                    return
                  return { ...c, transform: { ...t, scale, scaleY } }
                },
                { prefix: axis === 'width' ? 'W' : 'H', min: 1 },
              ),
            )}
          </div>
        </Row>
        <Row label={name('clipOpacity')}>
          {field(
            'clipOpacity',
            (c) => (c.opacity ?? 1) * 100,
            (c, n) => ({ ...c, opacity: n / 100 }),
            { min: 0, max: 100, suffix: '%' },
          )}
        </Row>
        {trimFields}
      </TabsContent>
      {!still && (
        <TabsContent value="audio" tabIndex={-1} className={contentClass}>
          {audioFields}
        </TabsContent>
      )}
      <TabsContent value="color" tabIndex={-1} className="mt-0 min-h-0 flex-1">
        {colorControls}
      </TabsContent>
      <TabsContent value="speed" tabIndex={-1} className={contentClass}>
        {speedFields}
      </TabsContent>
    </Tabs>
  )
}
