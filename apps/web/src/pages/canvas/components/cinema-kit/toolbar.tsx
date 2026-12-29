import { cn } from '@opengencanvas/ui/lib/utils'
import { videoCinemaMessages } from '@/i18n/messages/video-cinema'
import { videoGuidanceMessages as messages } from '@/i18n/messages/video-guidance'
import { useCanvasEditor, useCanvasNodeWritable } from '@/pages/canvas/components/context'
import { CameraControl } from '@/pages/canvas/components/nodes/image/recipes/camera-control'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { cinemaStyles } from '@/constants/cinema-kit'
import type { CinemaLook } from '@/pages/canvas/editor/cinema-look'
import { CinemaDialog } from './dialog'
import { CinemaToolButton } from './toolbar-button'
import { VideoCinemaToolbar } from './video/toolbar'
import { StylePicker } from './style-picker'
import { PalettePicker } from './palette-picker'

export function CinemaToolbar({ node }: { node: CanvasNode }) {
  const writable = useCanvasNodeWritable(node.id)
  const video = node.type === 'video'
  const Tools = video ? VideoCinemaToolbar : ImageCinemaToolbar
  return (
    <div
      key={writable ? 'editable' : 'readonly'}
      role="group"
      aria-label={videoCinemaMessages.toolbar}
      className={cn(
        'cinema-toolbar grid min-w-0 flex-1 gap-1.5 max-[614px]:gap-1',
        video ? 'grid-cols-5' : 'grid-cols-3',
      )}
    >
      <Tools node={node} disabled={!writable} />
    </div>
  )
}

function ImageCinemaToolbar({ node, disabled }: { node: CanvasNode; disabled: boolean }) {
  const editor = useCanvasEditor()
  const look = node.data.cinemaLook
  const style = cinemaStyles.find(([name]) => name === look?.style)
  const recipe = node.data.imageRecipe
  function updateLook(change: Partial<CinemaLook>) {
    const current = editor.read().nodes.find((item) => item.id === node.id)
    editor.commands.setCinemaLook(node.id, { ...current?.data.cinemaLook, ...change })
  }

  return (
    <>
      {node.type === 'image' && (
        <CameraControl
          disabled={disabled}
          camera={recipe?.camera}
          change={(camera) => {
            const current = editor.read().nodes.find((n) => n.id === node.id)?.data.imageRecipe
            const next = { ...current, id: current?.id ?? 'custom', camera } as const
            editor.commands.setImageRecipe(
              node.id,
              !camera && next.id === 'custom' && !next.output && !next.style ? undefined : next,
            )
          }}
        />
      )}
      <CinemaDialog
        title={messages.titles.palette}
        trigger={
          <CinemaToolButton
            kind="palette"
            disabled={disabled}
            selection={look?.palette?.name}
            palette={look?.palette}
          />
        }
      >
        {(close) => (
          <PalettePicker
            value={look?.palette}
            save={(palette) => {
              updateLook({ palette })
              close()
            }}
          />
        )}
      </CinemaDialog>
      <CinemaDialog
        title={messages.titles.style}
        trigger={
          <CinemaToolButton
            kind="style"
            disabled={disabled}
            selection={look?.style}
            cover={style && '/skill-covers/' + style[1] + '.webp'}
          />
        }
      >
        {(close) => (
          <StylePicker
            value={look?.style}
            save={(style) => {
              updateLook({ style })
              close()
            }}
          />
        )}
      </CinemaDialog>
    </>
  )
}
