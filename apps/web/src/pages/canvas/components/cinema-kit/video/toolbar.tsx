import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { videoCinemaMessages as m } from '@/i18n/messages/video-cinema'
import { useCanvasEditor } from '@/pages/canvas/components/context'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { cameraFields, type CinemaLook, type CinemaVideo } from '@/pages/canvas/editor/cinema-look'
import { promptParts, promptReferences } from '@/pages/canvas/editor/prompt'
import { CinemaDialog } from '../dialog'
import { StylePicker } from '../style-picker'
import { MotionPicker } from '../motion-picker'
import { FilmPicker } from './shooting'
import { Viewfinder } from './viewfinder/viewfinder'
import { matchesPalette, type Page } from './viewfinder/looks'
import { videoGuidanceMessages as g } from '@/i18n/messages/video-guidance'
import { mediaRoot, videoPalettes } from './previews'
import { GuidancePicker, GuideIcon } from './guidance-picker'
import { catalog, compositionFor, setComposition, type Category } from './guidance'

type Slot = keyof typeof g.titles

function SlotIcon({ kind }: { kind: Slot }) {
  if (kind === 'palette')
    return (
      <svg viewBox="0 0 36 28" className="size-full bg-linear-to-b from-[#353535] to-[#141414]">
        <circle cx="14" cy="16" r="5" fill="#41b63b" opacity=".6" />
        <circle cx="21" cy="16" r="5" fill="#4044d1" opacity=".6" />
        <circle cx="18" cy="11" r="5" fill="#d14545" opacity=".6" />
      </svg>
    )
  if (kind === 'camera')
    return (
      <img
        src={mediaRoot + 'camera-settings-still.svg'}
        alt=""
        className="size-full object-contain"
      />
    )
  const color = kind === 'style' ? '#a4a3a0' : kind === 'composition' ? '#6c52a5' : '#a7963f'
  return (
    <svg viewBox="0 0 36 28" className="size-full bg-[#1b1b1b]">
      <rect x="2.5" y="2.5" width="31" height="23" rx="4" fill={color} />
      <g fill="#232124" stroke="#232124" strokeLinejoin="round">
        {kind === 'composition' ? (
          <>
            <path d="M3 8H8V12H3ZM11 3V8H28V3M22 20V25H28V20" stroke="none" />
            <path
              d="M7 12L4 24M7 12L11 25M7 12L7 25M29 4V25M29 8H24"
              fill="none"
              strokeWidth="1.4"
            />
            <path d="M11 10H22V18H11Z" fill="none" stroke={color} strokeWidth="3" />
            <path d="M11 12V10H14M20 10H22V12M11 16V18H14M20 18H22V16" fill="none" />
          </>
        ) : (
          <g transform={kind === 'pace' ? 'rotate(17 18 14)' : undefined}>
            <path d="M13 11H24V18H13ZM12 12L8 10V18L12 16ZM24 13L27 11V15H24Z" />
            <path d="M14 20H23M18 19L15 25M19 19L22 25M19 18V25" strokeWidth="1.8" fill="none" />
            <circle cx="17" cy="8" r="2.7" />
            <circle cx="23" cy="8" r="2.7" />
            {kind === 'pace' && <path d="M2 13H6M1 16H6M27 18H35M28 21H34" strokeWidth="1.5" />}
          </g>
        )}
      </g>
    </svg>
  )
}

export function VideoCinemaToolbar({ node, disabled }: { node: CanvasNode; disabled: boolean }) {
  const editor = useCanvasEditor()
  const { video = {}, palette, style } = node.data.cinemaLook ?? {}
  const camera = cameraFields.map((k) => video[k]).filter(Boolean)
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
  const active = {
    style,
    palette: palette?.name,
    composition: compositionFor(node.data.prompt)?.id,
    pace: video.pace,
  }
  function apply(kind: Category, id?: string) {
    switch (kind) {
      case 'style':
        update({}, { style: id })
        break
      case 'pace':
        update({ pace: catalog.pace.find((c) => c.id === id)?.id })
        break
      case 'palette': {
        const item = videoPalettes.find((c) => c.name === id)
        update(
          {},
          {
            palette: item
              ? { name: item.name, colors: item.colors, strength: palette?.strength ?? 100 }
              : undefined,
          },
        )
        break
      }
      case 'composition': {
        const doc = editor.read()
        const current = doc.nodes.find((n) => n.id === node.id)
        if (current && doc.writable)
          editor.commands.editPrompt(
            node.id,
            setComposition(promptParts(current, promptReferences(doc, node.id)), id),
          )
      }
    }
  }
  function trigger(kind: Slot) {
    const title = g.titles[kind]
    const option = kind === 'camera' ? undefined : catalog[kind].find((c) => c.id === active[kind])
    const value =
      kind === 'camera'
        ? camera.join(', ')
        : [
            option?.name ?? active[kind],
            kind === 'style' && video.genre,
            kind === 'style' && video.era,
            kind === 'palette' && (video.lighting ?? (video.lights && m.custom)),
          ]
            .filter(Boolean)
            .join(', ')
    const cover =
      kind === 'palette' ? paletteCover : option && 'cover' in option ? option.cover : undefined
    return (
      <Button
        variant="ghost"
        disabled={disabled}
        className="reel-trigger h-12 min-w-0 justify-start gap-2 rounded-content bg-contrast/5 px-2 text-xs text-muted-foreground hover:bg-contrast/10 max-[520px]:justify-center max-[520px]:gap-1 max-[520px]:px-1"
        aria-label={value ? title + '：' + value : title}
        title={value || title}
      >
        <span
          className="relative flex h-7 w-9 shrink-0 overflow-hidden rounded-control bg-background/70 max-[520px]:hidden"
          aria-hidden
        >
          {cover ? (
            <img src={cover} className="size-full object-cover" alt="" />
          ) : kind === 'composition' && option ? (
            <GuideIcon id={option.id} />
          ) : (
            <SlotIcon kind={kind} />
          )}
          {kind === 'palette' && palette && (
            <span
              className="absolute inset-x-0 bottom-0 flex"
              style={{ height: cover ? '25%' : '100%' }}
            >
              {palette.colors.map((color, i) => (
                <span key={i} className="flex-1" style={{ backgroundColor: color }} />
              ))}
            </span>
          )}
        </span>
        <span className="flex min-w-0 flex-col items-start">
          <span>{title}</span>
          {value && <span className="max-w-full truncate text-foreground">{value}</span>}
        </span>
      </Button>
    )
  }
  return (
    <div role="group" aria-label={m.toolbar} className="grid min-w-0 flex-1 grid-cols-5 gap-1.5">
      {(Object.keys(catalog) as Category[]).map((kind) => (
        <CinemaDialog key={kind} title={g.titles[kind]} trigger={trigger(kind)}>
          {(close) => (
            <GuidancePicker
              kind={kind}
              current={active[kind]}
              onChange={(id) => {
                apply(kind, id)
                close()
              }}
            >
              {(kind === 'style' || kind === 'pace') && (
                <CinemaDialog
                  studio
                  title={m.film}
                  trigger={<Button variant="secondary">{m.film}</Button>}
                  reset={() =>
                    update(
                      { genre: undefined, era: undefined, pace: undefined },
                      { style: undefined },
                    )
                  }
                >
                  {(closeFilm) => (
                    <FilmPicker video={video} change={update} initialTab={kind} hasStyle={!!style}>
                      <StylePicker
                        value={style}
                        save={(style) => {
                          update({}, { style })
                          closeFilm()
                        }}
                      />
                    </FilmPicker>
                  )}
                </CinemaDialog>
              )}
              {kind === 'palette' &&
                (['palette', 'lighting'] as const).map((page) => (
                  <CinemaDialog
                    key={page}
                    studio
                    viewfinder
                    title={m[page]}
                    trigger={<Button variant="secondary">{m[page]}</Button>}
                  >
                    {() => viewer(page)}
                  </CinemaDialog>
                ))}
            </GuidancePicker>
          )}
        </CinemaDialog>
      ))}
      <CinemaDialog studio viewfinder title={m.camera} trigger={trigger('camera')}>
        {() => viewer('camera')}
      </CinemaDialog>
    </div>
  )
}
