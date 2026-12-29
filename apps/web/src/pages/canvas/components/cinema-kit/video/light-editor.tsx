import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { videoCinemaMessages as m } from '@/i18n/messages/video-cinema'
import type { CinemaLight } from '@/pages/canvas/editor/cinema-look'

const defaultLight: CinemaLight = {
  color: '#ffffff',
  brightness: 50,
  diffusion: 50,
}

export function LightEditor({
  initial,
  back,
  apply,
}: {
  initial?: CinemaLight[]
  back: () => void
  apply: (lights: CinemaLight[]) => void
}) {
  const [lights, setLights] = useState(initial ?? [defaultLight])
  const [index, setIndex] = useState(0)
  const light = lights[index]
  const change = (patch: Partial<CinemaLight>) =>
    setLights(lights.map((item, i) => (index === i ? { ...item, ...patch } : item)))
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto rounded-content bg-surface p-4">
        <div className="mt-auto flex justify-center gap-1">
          {lights.map((item, i) => (
            <Button
              key={i}
              size="sm"
              variant={i === index ? 'secondary' : 'ghost'}
              aria-pressed={i === index}
              onClick={() => setIndex(i)}
            >
              <span
                className="size-3 rounded-full border border-border"
                style={{ backgroundColor: item.color }}
              />
              {m.light(i)}
            </Button>
          ))}
          {lights.length === 1 ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setLights([...lights, defaultLight])
                setIndex(1)
              }}
            >
              <Plus className="size-3.5" />
              {m.addLight}
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              aria-label={m.removeLight}
              onClick={() => {
                setLights(lights.filter((_, i) => index !== i))
                setIndex(0)
              }}
            >
              <Trash2 className="size-3.5" />
            </Button>
          )}
        </div>
        <div className="mx-auto mb-auto grid w-full max-w-md gap-4">
          <label className="flex cursor-pointer items-center justify-between gap-2 rounded-control bg-secondary px-3 py-1">
            {m.color}
            <input
              type="color"
              aria-label={m.color}
              className="ml-auto size-8 cursor-pointer"
              value={light.color}
              onChange={(e) => change({ color: e.target.value })}
            />
            {light.color.toUpperCase()}
          </label>
          {(['brightness', 'diffusion'] as const).map((k) => (
            <label key={k} className="grid gap-1">
              <span className="flex justify-between">
                {m[k]}
                <span>{light[k]}%</span>
              </span>
              <input
                type="range"
                aria-label={m[k]}
                min={0}
                max={100}
                className="h-6 w-full accent-foreground"
                value={light[k]}
                onChange={(e) => change({ [k]: e.target.valueAsNumber })}
              />
            </label>
          ))}
        </div>
      </div>
      <footer className="flex justify-end gap-2">
        <Button variant="ghost" onClick={back}>
          {m.back}
        </Button>
        <Button onClick={() => apply(lights)}>{m.apply}</Button>
      </footer>
    </>
  )
}
