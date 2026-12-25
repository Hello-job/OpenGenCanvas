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
import type { Page } from './viewfinder/looks'
import { videoGuidanceMessages as g } from '@/i18n/messages/video-guidance'
import { videoPalettes } from './previews'
import { GuidancePicker } from './guidance-picker'
import { VideoToolbarDial } from './toolbar-art'
import { catalog, compositionFor, setComposition, type Category } from './guidance'

type Slot = keyof typeof g.titles

export function VideoCinemaToolbar({ node, disabled }: { node: CanvasNode; disabled: boolean }) {
  const editor = useCanvasEditor()
  const { video = {}, palette, style } = node.data.cinemaLook ?? {}
  const camera = cameraFields.map((k) => video[k]).filter(Boolean)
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
    const displayValue = kind === 'camera' && video.camera ? g.cameraBodies[video.camera] : value
    return (
      <Button
        variant="ghost"
        disabled={disabled}
        className="reel-trigger h-12 min-w-0 justify-start gap-[5px] rounded-[var(--radius-content)] pr-[5px] pl-[7px] text-left text-xs font-medium text-muted-foreground @max-[633px]:gap-1 @max-[633px]:pr-[3px] @max-[633px]:pl-[5px] @max-[574px]:flex-col @max-[574px]:justify-center @max-[574px]:gap-0.5 @max-[574px]:px-0 @max-[574px]:text-[11px]"
        aria-label={value ? title + '：' + value : title}
        title={value || title}
      >
        <VideoToolbarDial
          kind={kind}
          selected={!!value}
          option={option}
          video={video}
          palette={palette}
        />
        {value ? (
          <span className="flex max-w-full min-w-0 flex-col gap-px">
            <span className="text-[11px]/[14px] font-normal text-soft @max-[574px]:hidden">
              {title}
            </span>
            <span className="truncate text-xs/[17px] text-foreground @max-[633px]:text-[11px] @max-[574px]:leading-[14px] @max-[301px]:tracking-[-0.05em]">
              {displayValue}
            </span>
          </span>
        ) : (
          <span>{title}</span>
        )}
      </Button>
    )
  }
  return (
    <div
      role="group"
      aria-label={m.toolbar}
      className="video-toolbar @container grid min-w-0 flex-1 grid-cols-5 gap-1.5 max-[614px]:gap-1"
    >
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
