import { useRef, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { videoCinemaMessages as m } from '@/i18n/messages/video-cinema'
import type { CinemaLight, CinemaPalette, CinemaVideo } from '@/pages/canvas/editor/cinema-look'
import { previews, poster } from '../previews'
import { featured, lightingChoices, matchesPalette, type Lighting } from './looks'

type Adjust = (value: number, commit: boolean) => void
function Level({
  title,
  value,
  adjust,
  cancel,
}: {
  title: string
  value: number
  adjust: Adjust
  cancel: () => void
}) {
  const dragging = useRef(false)
  return (
    <label>
      {title}
      <input
        type="range"
        aria-label={title}
        min={0}
        max={100}
        value={value}
        style={{ backgroundSize: value + '% 4px, 100% 4px' }}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          dragging.current = true
        }}
        onChange={(e) => adjust(e.target.valueAsNumber, !dragging.current)}
        onPointerUp={(e) => {
          if (dragging.current) adjust(e.currentTarget.valueAsNumber, true)
          dragging.current = false
        }}
        onLostPointerCapture={() => {
          if (dragging.current) cancel()
          dragging.current = false
        }}
      />
      <output>{value}%</output>
    </label>
  )
}

function Swatches({ colors }: { colors: string[] }) {
  return (
    <span className="vf-swatches" aria-hidden>
      {colors.map((color, i) => (
        <i key={i} style={{ backgroundColor: color }} />
      ))}
    </span>
  )
}

function Tile({
  name,
  label,
  src,
  selected,
  children,
  choose,
}: {
  name: string
  label: string
  src: string
  selected: boolean
  children?: ReactNode
  choose: () => void
}) {
  return (
    <button type="button" title={name} aria-pressed={selected} onClick={choose}>
      <span className="vf-shot">
        <img src={src} alt="" />
        {children}
        {selected && (
          <span className="vf-check">
            <Check />
          </span>
        )}
      </span>
      {label}
    </button>
  )
}

export function GradeControls({
  value,
  change,
  cancel,
}: {
  value?: CinemaPalette
  change: (palette: CinemaPalette, commit: boolean) => void
  cancel: () => void
}) {
  const palette = value ?? featured[0]
  const strength = value ? (value.strength ?? 100) : 0
  return (
    <>
      <div className="vf-controls vf-palette">
        <div className="vf-color-info">
          <strong title={value?.name}>{value?.name ?? m.auto}</strong>
          <Swatches colors={value?.colors ?? []} />
        </div>
        <Level
          title={m.strength}
          value={strength}
          cancel={cancel}
          adjust={(n, commit) =>
            change({ name: palette.name, colors: palette.colors, strength: n }, commit)
          }
        />
      </div>
      <div className="vf-presets">
        {featured.map((p) => (
          <Tile
            key={p.name}
            name={p.name}
            label={p.label}
            src={p.cover}
            selected={matchesPalette(value, p)}
            choose={() =>
              change({ name: p.name, colors: p.colors, strength: strength || 100 }, true)
            }
          >
            <Swatches colors={p.colors} />
          </Tile>
        ))}
      </div>
    </>
  )
}

export function LightControls({
  lights,
  selected,
  select,
  preset,
  change,
  choose,
  cancel,
}: {
  lights: CinemaLight[]
  selected: number
  select: (index: number) => void
  preset: CinemaVideo['lighting']
  change: (lights: CinemaLight[], commit: boolean) => void
  choose: (name: Lighting) => void
  cancel: () => void
}) {
  const current = lights[selected]
  function adjust(patch: Partial<CinemaLight>, commit = true) {
    change(
      lights.map((l, i) => (i === selected ? { ...l, ...patch } : l)),
      commit,
    )
  }
  return (
    <>
      <div className="vf-controls vf-lights">
        {lights.length > 1 && (
          <div className="vf-light-switch">
            {lights.map((_, index) => (
              <button
                key={index}
                type="button"
                aria-pressed={index === selected}
                onClick={() => select(index)}
              >
                {m.light(index)}
              </button>
            ))}
          </div>
        )}
        <label className="vf-temp">
          {lights.length === 1 && m.color}
          <input
            type="color"
            aria-label={m.color}
            value={current.color}
            onChange={(e) => adjust({ color: e.target.value })}
          />
        </label>
        {(['brightness', 'diffusion'] as const).map((key) => (
          <Level
            key={key}
            title={m[key]}
            value={current[key]}
            adjust={(n, commit) => adjust({ [key]: n }, commit)}
            cancel={cancel}
          />
        ))}
      </div>
      <div className="vf-presets">
        {lightingChoices.map((name) => (
          <Tile
            key={name}
            name={name}
            label={m.lightingLabels[name]}
            src={poster(previews[name])}
            selected={preset === name}
            choose={() => choose(name)}
          />
        ))}
      </div>
    </>
  )
}
