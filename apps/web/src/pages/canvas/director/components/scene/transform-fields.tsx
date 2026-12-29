import { getDirectorCameraTransformPatch } from '../../utils/camera-transform'
import { Diamond } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { useDirectorDeskSessionStore as session } from '@/pages/canvas/director/store/director-session'
import {
  axes,
  channelFor,
  sampleDirectorObject,
  writeProperty,
  propertyTime,
  type PropertyChannel,
  type VectorField,
} from '@/pages/canvas/director/utils/property-animation'
import { getDirectorTimelineDuration } from '@/pages/canvas/director/utils/camera-motion-timeline'
import type { DirectorSceneObject, DirectorVector3 } from '@/types/director'

const fields = { position: '位置', rotation: '旋转', scale: '缩放', fov: '视场角' } as const

export function DirectorTransformFields({ object }: { object: DirectorSceneObject }) {
  const duration = session((s) => (s.project ? getDirectorTimelineDuration(s.project) : 0))
  const fps = session((s) => s.project?.timelineFps ?? 30)
  const time = propertyTime(session((s) => s.motionProgress) * duration, fps)
  const sample = sampleDirectorObject(object, time)
  const update = session((s) => s.updateObject)
  const active = (key: PropertyChannel) =>
    object.animation?.[key]?.some((point) => Math.abs(point.time - time) < 1e-6)
  function valueFor(channel: PropertyChannel) {
    if (channel === 'fov') return sample.fov ?? 50
    const field = channel.slice(0, -1) as VectorField
    return sample[field][axes.indexOf(channel.at(-1) as (typeof axes)[number])]
  }
  function toggle(channels: PropertyChannel[]) {
    const remove = channels.every(active)
    let animation = object.animation
    for (const key of channels)
      animation = writeProperty(animation, key, time, remove ? null : valueFor(key))
    update(object.id, { animation })
  }
  function keyButton(label: string, channels: PropertyChannel[]) {
    return (
      <Button
        size="icon"
        variant="ghost"
        aria-label={label + '关键帧'}
        title={label + '关键帧'}
        aria-pressed={channels.every(active)}
        className="size-8 shrink-0 [&[aria-pressed=true]_svg]:fill-current"
        onClick={() => toggle(channels)}
      >
        <Diamond className="size-3.5" />
      </Button>
    )
  }
  const names =
    object.kind === 'camera'
      ? (['position', 'rotation', 'fov'] as const)
      : (['position', 'rotation', 'scale'] as const)
  return (
    <section className="space-y-3" aria-label="变换">
      {names.map((field) => {
        const channels =
          field === 'fov' ? ['fov' as const] : axes.map((_, i) => channelFor(field, i))
        return (
          <fieldset key={field} className="space-y-1">
            <legend className="flex items-center gap-1">
              {fields[field]}
              {keyButton(fields[field], channels)}
            </legend>
            <div className="grid gap-1">
              {channels.map((channel, i) => {
                const degrees = field === 'rotation'
                const label = fields[field] + (field === 'fov' ? '' : ' ' + axes[i])
                return (
                  <div key={channel} className="flex items-center gap-2">
                    <label className="flex min-w-0 flex-1 items-center gap-2">
                      {field !== 'fov' && (
                        <span className="w-4 text-muted-foreground">{axes[i]}</span>
                      )}
                      <Input
                        type="number"
                        aria-label={label}
                        step={degrees || field === 'fov' ? 1 : 0.1}
                        min={field === 'scale' ? 0.01 : field === 'fov' ? 10 : undefined}
                        max={field === 'scale' ? 100 : field === 'fov' ? 120 : undefined}
                        className="h-8"
                        value={Number(
                          (valueFor(channel) * (degrees ? 180 / Math.PI : 1)).toFixed(3),
                        )}
                        onChange={(e) => {
                          const value = e.target.valueAsNumber
                          if (
                            !Number.isFinite(value) ||
                            e.target.validity.rangeOverflow ||
                            e.target.validity.rangeUnderflow
                          )
                            return
                          if (field === 'fov') {
                            update(object.id, { fov: value })
                            return
                          }
                          const next = [...sample[field]] as DirectorVector3
                          next[i] = value * (degrees ? Math.PI / 180 : 1)
                          update(
                            object.id,
                            object.kind === 'camera' && field === 'rotation'
                              ? getDirectorCameraTransformPatch('rotate', {
                                  ...sample,
                                  rotation: next,
                                })
                              : { [field]: next },
                          )
                        }}
                      />
                    </label>
                    {field !== 'fov' && keyButton(label, [channel])}
                  </div>
                )
              })}
            </div>
          </fieldset>
        )
      })}
    </section>
  )
}
