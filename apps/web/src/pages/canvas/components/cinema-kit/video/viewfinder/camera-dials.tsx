import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { motion, useMotionValueEvent, useTransform } from 'motion/react'
import { videoDirections } from '@/constants/cinema-kit'
import { videoCinemaMessages as m } from '@/i18n/messages/video-cinema'
import { cameraFields, type CinemaVideo } from '@/pages/canvas/editor/cinema-look'
import { mediaRoot, poster, previews } from '../previews'
import { eraTarget, useRuler, rulerInterval } from '../era-ruler'
import { wrap } from '../reel'

type Props = {
  video: CinemaVideo
  change: (patch: CinemaVideo) => void
  tick: (speed: number) => void
}
type Field = (typeof cameraFields)[number]
const fieldLabels = { camera: m.body, lens: m.lens, aperture: m.aperture }
function CameraDial({ field, video, change, tick }: Props & { field: Field }) {
  const options = [
    undefined,
    ...(Object.keys(videoDirections[field]) as NonNullable<CinemaVideo[Field]>[]),
  ]
  const index = Math.max(0, options.indexOf(video[field]))
  const { position, bind, step, scrubbing } = useRuler(
    index,
    options.length,
    (n) => change({ [field]: options[n] }),
    tick,
  )
  const offset = useTransform(position, (x) => (-wrap(x, rulerInterval) / rulerInterval) * 70)
  const [preview, setPreview] = useState(index)
  useMotionValueEvent(position, 'change', (x) => setPreview(wrap(eraTarget(x), options.length)))
  const name = options[scrubbing ? preview : index],
    label = fieldLabels[field]
  const value = !name
    ? m.auto
    : field === 'aperture'
      ? name.split(' ')[0]
      : field === 'lens' && name in m.lensLabels
        ? m.lensLabels[name as keyof typeof m.lensLabels]
        : name
  return (
    <div {...bind} className="vf-bank" role="group" aria-label={label} tabIndex={-1}>
      <span className="vf-label">{label}</span>
      <div className="vf-optic">
        <button
          type="button"
          data-reel-control=""
          aria-label={m.previous(label)}
          onClick={() => step(-1)}
        >
          <ChevronLeft />
        </button>
        <div className="vf-gear">
          <img
            key={value}
            className={name ? '' : 'vf-auto'}
            src={name ? poster(previews[name]) : mediaRoot + field + '-auto.svg'}
            alt=""
            draggable={false}
          />
        </div>
        <button
          type="button"
          data-reel-control=""
          aria-label={m.next(label)}
          onClick={() => step(1)}
        >
          <ChevronRight />
        </button>
      </div>
      <strong className="vf-value" title={name} aria-live="polite">
        {value}
      </strong>
      <div className="vf-scale" aria-hidden>
        <motion.span style={{ x: offset }} />
      </div>
    </div>
  )
}
export function CameraDials(props: Props) {
  return (
    <div className="vf-cameras">
      {cameraFields.map((field) => (
        <CameraDial key={field} field={field} {...props} />
      ))}
    </div>
  )
}
