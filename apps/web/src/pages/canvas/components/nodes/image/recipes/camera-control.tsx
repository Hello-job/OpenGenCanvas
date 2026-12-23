import { useState, useEffect, useRef } from 'react'
import { ChevronUp, ChevronDown } from 'lucide-react'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { CinemaDialog, kitButtonClass } from '@/pages/canvas/components/cinema-kit/dialog'
import type { ImageRecipe } from '@/pages/canvas/editor/image/recipes/catalog'
import options from '@/pages/canvas/editor/image/recipes/camera-options.json'

type Camera = NonNullable<ImageRecipe['camera']>
type WheelItem = { value: string; label: string; image?: string }
const base = import.meta.env.BASE_URL + 'canvas/camera/'
const defaults: Camera = { body: 'auto', lens: 'auto', focal: 'auto', aperture: 'auto' }
const columns = [
  ['body', '相机'],
  ['lens', '镜头'],
  ['focal', '焦距'],
  ['aperture', '光圈'],
] as const

function CameraWheel({
  label,
  items,
  value,
  onChange,
}: {
  label: string
  items: WheelItem[]
  value: string
  onChange: (value: string) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const index = Math.max(
    0,
    items.findIndex((item) => item.value === value),
  )
  const current = items[index]
  const previous = items[(index + items.length - 1) % items.length]
  const next = items[(index + 1) % items.length]
  useEffect(() => {
    const host = ref.current
    if (!host) return
    let last = -Infinity
    function wheel(event: WheelEvent) {
      event.preventDefault()
      event.stopPropagation()
      if (!event.deltaY || event.timeStamp - last < 160) return
      last = event.timeStamp
      onChange(event.deltaY > 0 ? next.value : previous.value)
    }
    host.addEventListener('wheel', wheel, { passive: false })
    return () => host.removeEventListener('wheel', wheel)
  }, [next.value, previous.value, onChange])
  return (
    <div
      role="group"
      aria-label={label}
      ref={ref}
      className="flex min-w-0 flex-col items-center gap-1"
    >
      <span className="mb-1 text-soft">{label}</span>
      <Button
        size="icon"
        variant="ghost"
        aria-label={'上一个' + label}
        onClick={() => onChange(previous.value)}
      >
        <ChevronUp className="size-3.5" />
      </Button>
      <div className="grid h-24 w-full content-center justify-items-center gap-1 rounded-content bg-secondary p-1">
        {current.image && (
          <img src={base + current.image} alt="" className="h-12 max-w-full object-contain" />
        )}
        <span aria-live="polite" className="max-w-full truncate">
          {current.label}
        </span>
      </div>
      <Button
        size="icon"
        variant="ghost"
        aria-label={'下一个' + label}
        onClick={() => onChange(next.value)}
      >
        <ChevronDown className="size-3.5" />
      </Button>
    </div>
  )
}

function CameraForm({ camera, save }: { camera?: Camera; save: (next?: Camera) => void }) {
  const [draft, setDraft] = useState(camera ?? defaults)
  const body = options.body.find((item) => item.value === draft.body)
  return (
    <>
      <div className="min-h-0 overflow-y-auto">
        <div className="mx-auto mb-4 grid aspect-video max-h-[20dvh] place-items-center rounded-content bg-surface-dim">
          <img
            alt={body?.label}
            src={base + (body?.image ?? 'lens-off.png')}
            className="h-full min-h-0 object-contain"
          />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {columns.map(([key, label]) => (
            <CameraWheel
              key={key}
              label={label}
              items={options[key]}
              value={draft[key]}
              onChange={(value) => setDraft({ ...draft, [key]: value })}
            />
          ))}
        </div>
      </div>
      <footer className="flex justify-end gap-2">
        {camera && (
          <Button variant="ghost" onClick={() => save(undefined)}>
            清除
          </Button>
        )}
        <Button
          onClick={() =>
            save(
              columns.every(([key]) => draft[key] === 'auto')
                ? undefined
                : { ...draft, enabled: true },
            )
          }
        >
          确认
        </Button>
      </footer>
    </>
  )
}

export function CameraControl({
  camera,
  disabled,
  change,
}: {
  camera?: Camera
  disabled: boolean
  change: (next?: Camera) => void
}) {
  const active = camera && camera.enabled !== false
  const name = active
    ? columns
        .map(([k]) => options[k].find((i) => i.value === camera[k] && i.value !== 'auto')?.label)
        .filter(Boolean)
        .join(' · ')
    : ''
  return (
    <CinemaDialog
      title="相机"
      trigger={
        <Button
          variant="ghost"
          disabled={disabled}
          className={kitButtonClass}
          aria-label={name ? '相机：' + name : '相机'}
        >
          <span className="canvas-cinema-icon" aria-hidden="true">
            <span className="canvas-cinema-camera-icon" data-configured={active ? '' : undefined} />
          </span>
          <span className="truncate">{name || '相机'}</span>
        </Button>
      }
    >
      {(close) => (
        <CameraForm
          camera={camera}
          save={(next) => {
            change(next)
            close()
          }}
        />
      )}
    </CinemaDialog>
  )
}
