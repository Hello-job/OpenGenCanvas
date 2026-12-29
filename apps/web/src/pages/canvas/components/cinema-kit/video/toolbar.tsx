import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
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
import { GuidancePicker, GuideIcon } from './guidance-picker'
import { CinemaToolButton } from '../toolbar-button'
import { irisAngles, PaceMeter } from './toolbar-art'
import { catalog, compositionFor, setComposition, type Category, type Choice } from './guidance'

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
    const option: Choice | undefined =
      kind === 'camera' ? undefined : catalog[kind].find((c) => c.id === active[kind])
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
      <CinemaToolButton
        kind={kind}
        disabled={disabled}
        selection={value}
        displayValue={displayValue}
        cover={option?.cover}
        palette={palette}
        irisAngle={video.camera && irisAngles[video.camera]}
      >
        {kind === 'composition' && option ? (
          <GuideIcon id={option.id} dial />
        ) : kind === 'pace' && video.pace ? (
          <PaceMeter pace={video.pace} />
        ) : null}
      </CinemaToolButton>
    )
  }
  return (
    <>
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
    </>
  )
}
