import { Video } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { videoCinemaMessages as m } from '@/i18n/messages/video-cinema'
import { useCanvasEditor } from '@/pages/canvas/components/context'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import {
  cameraFields,
  filmFields,
  type CinemaLook,
  type CinemaVideo,
} from '@/pages/canvas/editor/cinema-look'
import { promptParts, promptReferences } from '@/pages/canvas/editor/prompt'
import { CinemaDialog } from '../dialog'
import { StylePicker } from '../style-picker'
import { MotionPicker } from '../motion-picker'
import { FilmPicker } from './shooting'
import { Viewfinder } from './viewfinder/viewfinder'
import { matchesPalette, type Page } from './viewfinder/looks'
import { mediaRoot, poster, clip, previews, videoPalettes } from './previews'

function Setting({
  title,
  value,
  cover,
  animated,
  colors,
  disabled,
  reset,
  viewfinder,
  children,
}: {
  title: string
  value?: string
  animated?: string
  cover?: string
  colors?: string[]
  disabled: boolean
  reset?: () => void
  viewfinder?: boolean
  children: (close: () => void) => ReactNode
}) {
  return (
    <CinemaDialog
      studio
      title={title}
      reset={reset}
      viewfinder={viewfinder}
      trigger={
        <Button
          variant="ghost"
          disabled={disabled}
          className="reel-trigger h-12 min-w-0 justify-start gap-2 rounded-[var(--radius-content)] bg-field px-2 text-foreground hover:bg-surface-hover max-[365px]:gap-1 max-[365px]:px-1"
          onPointerEnter={(event) => {
            if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
            void event.currentTarget
              .querySelector('video')
              ?.play()
              .catch(() => {})
          }}
          onPointerLeave={(event) => event.currentTarget.querySelector('video')?.pause()}
          aria-label={value ? title + '：' + value : title}
          title={value || title}
        >
          <span
            className="reel-icon relative flex size-8 shrink-0 overflow-hidden max-[365px]:size-6"
            aria-hidden
          >
            {cover && <img src={cover} alt="" className="size-full object-cover" />}
            {animated &&
              (animated.endsWith('.svg') ? (
                <img src={animated} alt="" className="reel-hover" />
              ) : (
                <video
                  src={animated}
                  muted
                  loop
                  playsInline
                  preload="none"
                  className="reel-hover"
                />
              ))}
            {colors && (
              <span
                className="absolute inset-x-0 bottom-0 flex"
                style={{ height: cover ? '25%' : '100%' }}
              >
                {colors.map((color, i) => (
                  <span key={i} className="flex-1" style={{ backgroundColor: color }} />
                ))}
              </span>
            )}
          </span>
          <span className="flex min-w-0 flex-col items-start leading-tight">
            <span className="max-w-full truncate text-[10px] text-muted-foreground">{title}</span>
            <span className="max-w-full truncate">{value || m.auto}</span>
          </span>
        </Button>
      }
    >
      {children}
    </CinemaDialog>
  )
}

export function VideoCinemaToolbar({ node, disabled }: { node: CanvasNode; disabled: boolean }) {
  const editor = useCanvasEditor()
  const { video = {}, palette, style } = node.data.cinemaLook ?? {}
  const film = filmFields.map((k) => video[k]).filter(Boolean)
  const camera = cameraFields.map((k) => video[k]).filter(Boolean)
  const light = video.lighting ? previews[video.lighting] : 'light-auto'
  const paletteCover = videoPalettes.find((p) => matchesPalette(palette, p))?.cover
  function update(change: CinemaVideo, look: Omit<CinemaLook, 'video'> = {}) {
    const current = editor.read().nodes.find((n) => n.id === node.id)?.data.cinemaLook
    const next = { ...current?.video, ...change }
    for (const key of Object.keys(next) as (keyof CinemaVideo)[]) {
      if (next[key] === undefined) delete next[key]
    }
    editor.commands.setCinemaLook(node.id, {
      ...current,
      ...look,
      video: Object.keys(next).length ? next : undefined,
    })
  }
  const motionPicker = () => (
    <MotionPicker
      save={(name, description) => {
        const doc = editor.read()
        const current = doc.nodes.find((n) => n.id === node.id)
        if (current && doc.writable)
          editor.commands.editPrompt(node.id, [
            ...promptParts(current, promptReferences(doc, current.id)),
            {
              type: 'text',
              text: (current.data.prompt.trim() ? '\n\n' : '') + m.motion(name, description),
            },
          ])
      }}
    />
  )
  const viewer = (page: Page) => (
    <Viewfinder page={page} video={video} palette={palette} update={update}>
      {page === 'camera' && motionPicker()}
    </Viewfinder>
  )
  return (
    <div role="group" aria-label={m.toolbar} className="flex min-w-0 flex-1 items-center gap-1">
      <div className="grid min-w-0 flex-1 grid-cols-2 gap-1 min-[590px]:grid-cols-4">
        <Setting
          title={m.film}
          disabled={disabled}
          value={[...film, style].filter(Boolean).join(', ')}
          cover={mediaRoot + 'camera-roll-still.svg'}
          animated={mediaRoot + 'camera-roll-animated.svg'}
          reset={() =>
            update({ genre: undefined, era: undefined, pace: undefined }, { style: undefined })
          }
        >
          {(close) => (
            <FilmPicker video={video} change={update} hasStyle={!!style}>
              <StylePicker
                value={style}
                save={(style) => {
                  update({}, { style })
                  close()
                }}
              />
            </FilmPicker>
          )}
        </Setting>
        <Setting
          title={m.camera}
          disabled={disabled}
          value={camera.join(', ')}
          cover={mediaRoot + 'camera-settings-still.svg'}
          animated={mediaRoot + 'camera-settings.svg'}
          viewfinder
        >
          {() => viewer('camera')}
        </Setting>
        <Setting
          title={m.palette}
          disabled={disabled}
          value={palette?.name}
          cover={paletteCover}
          colors={palette?.colors ?? videoPalettes[0].colors}
          viewfinder
        >
          {() => viewer('palette')}
        </Setting>
        <Setting
          title={m.lighting}
          disabled={disabled}
          value={video.lighting ?? (video.lights && m.custom)}
          cover={video.lights ? undefined : poster(light)}
          animated={video.lights ? undefined : clip(light)}
          colors={video.lights?.map((l) => l.color)}
          viewfinder
        >
          {() => viewer('lighting')}
        </Setting>
      </div>
      <CinemaDialog
        studio
        title={m.motionShortcut}
        trigger={
          <Button
            variant="ghost"
            size="icon"
            disabled={disabled}
            aria-label={m.motionShortcut}
            title={m.motionShortcut}
            className="h-11 shrink-0 bg-field text-soft hover:bg-surface-hover"
          >
            <Video className="size-3.5" aria-hidden />
          </Button>
        }
      >
        {motionPicker}
      </CinemaDialog>
    </div>
  )
}
