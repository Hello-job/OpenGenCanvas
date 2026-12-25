import { useState, type ReactNode } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  GalleryHorizontal,
  Hourglass,
  PanelsTopLeft,
} from 'lucide-react'
import { videoDirections } from '@/constants/cinema-kit'
import { videoCinemaMessages as m } from '@/i18n/messages/video-cinema'
import { filmFields, type CinemaVideo } from '@/pages/canvas/editor/cinema-look'
import { poster, previews } from './previews'
import { PreviewVideo, useReelAudio } from './playback'
import { useReel, wrap } from './reel'
import { EraRuler, useRuler } from './era-ruler'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'

type Film = (typeof filmFields)[number]
type PickerProps = {
  video: CinemaVideo
  change: (update: CinemaVideo) => void
  children: ReactNode
}

const icons = {
  genre: GalleryHorizontal,
  era: Hourglass,
  pace: Clapperboard,
  style: PanelsTopLeft,
}
function Sections<T extends keyof typeof icons>({
  items,
  selected,
  select,
  active,
  children,
}: {
  items: readonly T[]
  selected: T
  select: (tab: T) => void
  active: (tab: T) => boolean
  children: ReactNode
}) {
  return (
    <div className="reel-sections">
      <div className="reel-tabs" role="tablist">
        {items.map((key) => {
          const Icon: typeof Clapperboard = icons[key]
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={key === selected}
              onClick={() => select(key)}
            >
              <Icon size={17} strokeWidth={1.6} aria-hidden />
              {m[key]}
              {active(key) && <span className="reel-dot" aria-hidden />}
            </button>
          )
        })}
      </div>
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col" role="tabpanel">
        {children}
      </div>
    </div>
  )
}
const fallback = { genre: 'general', era: 'era-auto', pace: 'pace-auto' }
const segments: Record<string, number> = {
  chaotic: 12,
  dynamic: 7,
  calm: 3,
  'single-shot': 1,
  'pace-auto': 6,
}
function Arrow({
  field,
  delta,
  step,
}: {
  field: Film
  delta: -1 | 1
  step: (delta: number) => void
}) {
  const Icon = delta < 0 ? ChevronLeft : ChevronRight
  return (
    <button
      type="button"
      data-reel-control=""
      className="reel-glass reel-arrow"
      aria-label={delta < 0 ? m.previous(m[field]) : m.next(m[field])}
      onClick={() => step(delta)}
    >
      <Icon size={18} strokeWidth={1.5} aria-hidden />
    </button>
  )
}

function useChoice(
  field: Exclude<Film, 'era'>,
  video: CinemaVideo,
  change: PickerProps['change'],
  tick: (velocity: number) => void,
) {
  const values = [
    undefined,
    ...(Object.keys(videoDirections[field]) as NonNullable<CinemaVideo[typeof field]>[]),
  ]
  const index = Math.max(0, values.indexOf(video[field]))
  const { position, step, bind } = useReel(
    index,
    values.length,
    (i) => change({ [field]: values[i] }),
    tick,
  )
  const center = Math.round(position)
  function slot(n: number) {
    const key = values[wrap(n, values.length)]
    const name = key
      ? field === 'genre'
        ? m.genres[key as keyof typeof m.genres]
        : key
      : field === 'genre'
        ? m.general
        : m.automatic
    const distance = n - position
    return {
      key,
      name,
      distance,
      active: n === center,
      media: key ? previews[key] : fallback[field],
    }
  }
  return {
    bind,
    step,
    position,
    current: slot(center),
    cards: [-2, -1, 0, 1, 2].map((offset) => ({
      n: center + offset,
      offset,
      ...slot(center + offset),
    })),
  }
}

const eras = [undefined, ...(Object.keys(videoDirections.era) as NonNullable<CinemaVideo['era']>[])]
const labels = eras.map((era) => era ?? m.automatic)

type FilmProps = Omit<PickerProps, 'children'> & { audio: ReturnType<typeof useReelAudio> }
function EraPicker({ video, change, audio }: FilmProps) {
  const selected = Math.max(0, eras.indexOf(video.era))
  const { bind, position, select, step, scrubbing } = useRuler(
    selected,
    eras.length,
    (i) => change({ era: eras[i] }),
    audio.tick,
  )
  const media = video.era ? previews[video.era] : fallback.era
  const reduced = useReducedMotion()
  return (
    <div
      {...bind}
      className="reel-stage reel-era"
      role="group"
      aria-label={m.era}
      tabIndex={-1}
      data-scrubbing={scrubbing || undefined}
    >
      <div className="reel-intro">
        <div>{m.sectionTitle.era}</div>
        <p>{m.hint.era}</p>
      </div>
      {audio.buttons(true)}
      <div className="reel-monitor">
        <AnimatePresence initial={false}>
          <motion.div
            key={media}
            className="absolute inset-0"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduced ? 0 : 0.15, ease: 'easeOut' }}
          >
            <PreviewVideo file={media} sound={audio.sound} />
          </motion.div>
        </AnimatePresence>
      </div>
      <EraRuler position={position} labels={labels} selected={selected} select={select} />
      <div className="reel-controls">
        <Arrow field="era" delta={-1} step={step} />
        <span aria-live="polite" className="sr-only">
          {labels[selected]}
        </span>
        <Arrow field="era" delta={1} step={step} />
      </div>
    </div>
  )
}

function FilmReel({ field, video, change, audio }: FilmProps & { field: 'genre' | 'pace' }) {
  const { bind, step, current, cards, position } = useChoice(field, video, change, audio.tick)
  return (
    <div
      {...bind}
      className={'reel-stage reel-' + field}
      role="group"
      aria-label={m[field]}
      tabIndex={-1}
    >
      <div className="reel-intro">
        <div>{m.sectionTitle[field]}</div>
        <p>{m.hint[field]}</p>
      </div>
      {audio.buttons(true)}
      {field === 'genre' && (
        <div className="reel-disc" aria-hidden>
          <span style={{ transform: `rotate(${-position * 45}deg)` }} />
        </div>
      )}
      {cards.map(({ n, name, distance, offset, active, media }) => {
        const focus = Math.max(0, 1 - Math.abs(distance))
        const transform =
          field === 'genre'
            ? 'rotate(' +
              distance * 45 +
              'deg) translateY(calc(-1 * var(--orbit))) scale(' +
              (0.71 + 0.29 * focus) +
              ')'
            : 'translateX(' + distance * 100 + '%) scale(' + (0.67 + 0.33 * focus) + ')'
        return (
          <button
            type="button"
            key={n}
            tabIndex={-1}
            aria-label={name}
            aria-pressed={active}
            className="reel-frame"
            data-general={media === fallback.genre || undefined}
            onClick={() => step(offset)}
            style={{ transform, opacity: field === 'genre' ? 0.42 + 0.58 * focus : 1 }}
          >
            {active ? (
              <PreviewVideo
                file={media}
                sound={audio.sound}
                segments={field === 'pace' ? segments[media] : 0}
              />
            ) : (
              <img src={poster(media)} alt="" draggable={false} />
            )}
          </button>
        )
      })}
      <div className="reel-controls">
        <Arrow field={field} delta={-1} step={step} />
        <span aria-live="polite" className="reel-glass reel-value">
          {current.name}
        </span>
        <Arrow field={field} delta={1} step={step} />
      </div>
    </div>
  )
}

export function FilmPicker({
  video,
  change,
  hasStyle,
  initialTab = 'genre',
  children,
}: PickerProps & { hasStyle: boolean; initialTab?: Film | 'style' }) {
  const [tab, setTab] = useState<Film | 'style'>(initialTab)
  const audio = useReelAudio()
  return (
    <Sections
      items={[...filmFields, 'style']}
      selected={tab}
      select={setTab}
      active={(key) => (key === 'style' ? hasStyle : !!video[key])}
    >
      {tab === 'style' ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">{children}</div>
      ) : tab === 'era' ? (
        <EraPicker video={video} change={change} audio={audio} />
      ) : (
        <FilmReel key={tab} field={tab} video={video} change={change} audio={audio} />
      )}
    </Sections>
  )
}
