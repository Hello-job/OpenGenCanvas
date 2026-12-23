import { VideoCinemaToolbar } from './video/toolbar'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { useCanvasEditor, useCanvasNodeWritable } from '@/pages/canvas/components/context'
import { CameraControl } from '@/pages/canvas/components/nodes/image/recipes/camera-control'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { cinemaStyles } from '@/constants/cinema-kit'
import type { CinemaLook } from '@/pages/canvas/editor/cinema-look'
import { CinemaDialog, kitButtonClass } from './dialog'
import { StylePicker } from './style-picker'
import { PalettePicker } from './palette-picker'

const defaultPaletteSwatches = ['#68d6c3', '#769cff', '#b4a0f6', '#ffc19a']

export function CinemaToolbar({ node }: { node: CanvasNode }) {
  const editor = useCanvasEditor()
  const writable = useCanvasNodeWritable(node.id)
  if (node.type === 'video') {
    return (
      <VideoCinemaToolbar
        key={writable ? 'editable' : 'readonly'}
        node={node}
        disabled={!writable}
      />
    )
  }
  const look = node.data.cinemaLook
  const swatches = look?.palette?.colors.slice(0, 4) ?? defaultPaletteSwatches
  const style = cinemaStyles.find(([name]) => name === look?.style)
  const recipe = node.data.imageRecipe
  function updateLook(change: Partial<CinemaLook>) {
    const current = editor.read().nodes.find((item) => item.id === node.id)
    editor.commands.setCinemaLook(node.id, { ...current?.data.cinemaLook, ...change })
  }

  return (
    <div
      key={writable ? 'editable' : 'readonly'}
      role="group"
      aria-label="导演工具箱"
      className="flex min-w-0 flex-1 items-center gap-2"
    >
      {node.type === 'image' && (
        <CameraControl
          disabled={!writable}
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
        title="配色"
        trigger={
          <Button
            variant="ghost"
            disabled={!writable}
            className={kitButtonClass}
            aria-label={look?.palette ? '配色：' + look.palette.name : '配色'}
          >
            <span className="canvas-cinema-icon" aria-hidden="true">
              <span className="canvas-cinema-palette-icon">
                {swatches.map((color, i) => (
                  <span key={i} style={{ backgroundColor: color }} />
                ))}
              </span>
            </span>
            <span className="truncate">{look?.palette?.name ?? '配色'}</span>
          </Button>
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
        title="风格"
        trigger={
          <Button
            variant="ghost"
            disabled={!writable}
            className={kitButtonClass}
            aria-label={look?.style ? '风格：' + look.style : '风格'}
          >
            <span className="canvas-cinema-icon canvas-cinema-style-icon" aria-hidden="true">
              <span className="canvas-cinema-style-icon-cover">
                {style && (
                  <img
                    src={'/skill-covers/' + style[1] + '.webp'}
                    alt=""
                    className="block size-full object-cover"
                  />
                )}
              </span>
            </span>
            <span className="truncate">{look?.style ?? '风格'}</span>
          </Button>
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
    </div>
  )
}
