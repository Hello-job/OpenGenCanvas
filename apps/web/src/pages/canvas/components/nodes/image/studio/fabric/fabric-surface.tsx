import { useLayoutEffect, useRef, type PointerEvent } from 'react'
import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import type { EditorSession } from '../use-editor-session'
import { FabricEditorScene } from './fabric-scene'
import { useNotifications } from '@opengencanvas/ui/components/ui/toast-provider'

export function FabricSurface({
  doc,
  options,
  gestures,
  layers,
  viewport,
  cropping,
  imageCache,
}: Pick<EditorSession, 'doc' | 'options' | 'gestures' | 'layers' | 'viewport'> & {
  cropping: boolean
  imageCache: EditorSession['images']['imageCache']
}) {
  const toast = useNotifications()
  const { t } = useI18n()
  const host = useRef<HTMLDivElement>(null)
  const cursor = useRef<HTMLDivElement>(null)
  const scene = useRef<FabricEditorScene | null>(null)

  useLayoutEffect(() => {
    const element = document.createElement('canvas')
    host.current!.appendChild(element)
    const editor = new FabricEditorScene(element, imageCache)
    scene.current = editor
    return () => {
      scene.current = null
      editor.dispose()
      toast.dismiss('image-editor-layer-load')
      element.remove()
    }
  }, [imageCache, toast])

  useLayoutEffect(() => {
    const editor = scene.current!
    editor.update({
      elements: doc.elements,
      selectedIds: doc.selectedIds,
      background: doc.background,
      width: viewport.displayWidth,
      height: viewport.displayHeight,
      tool: options.activeTool,
      cropping,
      cursor: options.canvasCursor,
      brushColor: options.strokeRgba,
      brushWidth: options.brushWidth,
      penDraft: options.activeTool === 'pen' ? doc.penDraft : null,
      textLabel: t('canvas.imageEditor.text'),
      onImageError: (retry) =>
        toast.error(t('canvas.imageEditor.layerLoadError'), {
          id: 'image-editor-layer-load',
          action: { label: t('canvas.retry'), onClick: retry },
        }),
      onSelection: (ids) => {
        if (ids.length) doc.setSelectedIds(ids)
        else options.clearActiveLayerFocus()
      },
      onTransform: layers.commitLayerTransforms,
      onText: layers.commitText,
      onStroke: gestures.commitBrushStroke,
    })
    const id = options.consumeTextEdit()
    if (id) {
      editor.editText(id)
    }
  })

  const showCursor = ['freedraw', 'eraser', 'pen'].includes(options.activeTool)
  function positionCursor(event: PointerEvent<HTMLDivElement>) {
    const ring = cursor.current
    if (!ring) return
    const rect = event.currentTarget.getBoundingClientRect()
    const x = ((event.clientX - rect.left) * viewport.displayWidth) / rect.width
    const y = ((event.clientY - rect.top) * viewport.displayHeight) / rect.height
    ring.hidden = false
    ring.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`
  }
  return (
    <div
      className="relative touch-none"
      onPointerDown={(event) => {
        positionCursor(event)
        const editor = scene.current!
        if (options.activeTool === 'eraser') {
          gestures.handlePointerDown(event, editor.hitInk(event.nativeEvent), (id, stroke) =>
            editor.beginEraserPreview(id, stroke),
          )
        } else gestures.handlePointerDown(event)
      }}
      onPointerMove={(event) => {
        positionCursor(event)
        gestures.handlePointerMove(event)
      }}
      onPointerUp={gestures.handlePointerUp}
      onPointerCancel={(event) => {
        // Fabric 将拖动和笔刷的抬起事件绑定在 document。触控被系统中断时也要结束这次手势。
        if (
          event.isPrimary &&
          (options.activeTool === 'selection' || options.activeTool === 'freedraw')
        ) {
          event.currentTarget.ownerDocument.dispatchEvent(
            new window.PointerEvent('pointerup', {
              pointerId: event.pointerId,
              pointerType: event.pointerType,
              isPrimary: true,
              button: 0,
              clientX: event.clientX,
              clientY: event.clientY,
            }),
          )
        } else {
          gestures.handlePointerUp(event)
        }
      }}
      onPointerLeave={() => {
        if (cursor.current) cursor.current.hidden = true
      }}
    >
      <div ref={host} />
      {showCursor && (
        <div
          ref={cursor}
          aria-hidden="true"
          hidden
          className="pointer-events-none absolute top-0 left-0 rounded-full"
          style={{
            width: options.brushWidth,
            height: options.brushWidth,
            boxShadow: `0 0 0 ${1 / viewport.viewScale}px black, 0 0 0 ${2 / viewport.viewScale}px white`,
          }}
        />
      )}
    </div>
  )
}
