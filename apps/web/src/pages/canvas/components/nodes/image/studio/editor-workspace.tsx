import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { GenerationBar } from './generation-bar'
import React from 'react'
import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { TooltipProvider } from '@/pages/canvas/components/nodes/image/studio/ui'
import { LogOut, ImagePlus, Save, X } from 'lucide-react'
import { DrawingToolbar } from './tools/drawing-toolbar'

import { SourceTools } from './media/source-tools'
import { ImageEditorExportMenu } from './export/export-menu'
import { FabricSurface } from './fabric/fabric-surface'
import { PenControls } from './tools/pen-controls'
import type { EditorSession } from './use-editor-session'
import { CanvasSettings } from './properties/canvas-settings'
import { LayerProperties } from './properties/layer-properties'
import { BrushProperties } from './properties/brush-properties'
import { LayerPanel } from './layers/layer-panel'
import { CanvasStage } from './stage/canvas-stage'
import { CropHandles } from './media/crop-handles'
import { SaveDialog } from './export/save-dialog'
import './editor-workspace.css'

export function EditorWorkspace({ session }: { session: EditorSession }) {
  const { t } = useI18n()
  const {
    doc,
    options,
    gestures,
    layers,
    pen,
    crop,
    cutout,
    sources,

    persistence,
    downloads,
    viewport,
    images,
  } = session
  const { beginPropertyDrag } = doc.history
  const { activeTool } = options
  const { setWrapper, handleWrapperPointerDown, handleResizeMove, handleResizeEnd, panCursor } =
    viewport
  const { imageInputRef, importFiles } = sources
  const { exportFile } = downloads
  const { loading, setSaveDialog } = persistence
  const opener = React.useRef<HTMLElement | null>(null)
  const [penHint, setPenHint] = React.useState(false)
  const [dropDepth, setDropDepth] = React.useState(0)
  function endViewportGesture(event: React.PointerEvent<HTMLDivElement>) {
    handleResizeEnd()
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId)
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(next) => {
        if (!next && !loading) persistence.requestClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[129] bg-canvas" />
        <Dialog.Content
          aria-describedby={undefined}
          onEscapeKeyDown={(event) => {
            if (loading || penHint || (doc.penDraft && activeTool === 'pen')) {
              event.preventDefault()
              setPenHint(false)
            }
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            if (opener.current?.isConnected) opener.current.focus({ preventScroll: true })
          }}
          onOpenAutoFocus={() => {
            opener.current =
              document.activeElement instanceof HTMLElement ? document.activeElement : null
          }}
          className="image-editor-overlay fixed inset-0 z-[130] bg-panel font-sans [&_.lucide]:stroke-[1.5]"
        >
          <Dialog.Title className="sr-only">{t('canvas.toolbarItems.imageEditor')}</Dialog.Title>
          <div className="absolute inset-0">
            <header
              className="absolute top-0 right-0 left-0 z-50 flex flex-wrap items-center justify-between gap-2 px-2 py-2 text-foreground md:flex-nowrap md:gap-4 md:px-8 md:py-7"
              data-pan-ignore="true"
              onPointerDownCapture={(event) => {
                const target = event.target
                if (
                  event.button === 0 &&
                  target instanceof HTMLInputElement &&
                  target.type === 'range'
                ) {
                  beginPropertyDrag(event.pointerId)
                }
              }}
            >
              <CanvasSettings doc={doc} viewport={viewport} />

              <div className="order-last flex min-w-0 basis-full justify-center md:order-none md:flex-1">
                <div className="relative h-12 w-full max-w-3xl">
                  {activeTool === 'pen' && penHint && (
                    <div className="mx-auto flex w-fit items-center gap-2 rounded-control border border-line bg-popover px-3 py-1 text-sm text-popover-foreground">
                      {t('canvas.imageEditor.penHint')}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-6"
                        aria-label={t('canvas.imageEditor.dismiss')}
                        onClick={() => setPenHint(false)}
                      >
                        <X size={14} />
                      </Button>
                    </div>
                  )}

                  <LayerProperties
                    doc={doc}
                    layers={layers}
                    options={options}
                    crop={crop}
                    cutout={cutout}
                    sources={sources}
                    showLayerToolbar={gestures.showLayerToolbar}
                    penHint={penHint}
                  />
                  <BrushProperties
                    options={options}
                    showDrawToolbar={gestures.showDrawToolbar}
                    penHint={penHint}
                  />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <ImageEditorExportMenu onExport={exportFile} />
                <Button
                  variant="outline"
                  size="icon"
                  className="rounded-full"
                  disabled={loading}
                  title={t('canvas.annotation.save')}
                  aria-label={t('canvas.annotation.save')}
                  onClick={() => setSaveDialog('save')}
                >
                  <Save size={14} />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="rounded-full"
                  disabled={loading}
                  title={t('canvas.imageEditor.close')}
                  aria-label={t('canvas.imageEditor.close')}
                  onClick={persistence.requestClose}
                >
                  <LogOut size={14} />
                </Button>
              </div>
            </header>

            <div
              className="absolute inset-0"
              ref={setWrapper}
              onDragEnter={(event) => {
                if (event.dataTransfer.types.includes('Files')) {
                  event.preventDefault()
                  setDropDepth((depth) => depth + 1)
                }
              }}
              onDragLeave={(event) => {
                if (event.dataTransfer.types.includes('Files'))
                  setDropDepth((depth) => Math.max(0, depth - 1))
              }}
              onDragOver={(event) => {
                if (event.dataTransfer.types.includes('Files')) event.preventDefault()
              }}
              onDrop={(event) => {
                setDropDepth(0)
                if (!event.dataTransfer.files.length) return
                event.preventDefault()
                event.stopPropagation()
                if (!loading) void importFiles(Array.from(event.dataTransfer.files))
              }}
              onPointerDown={handleWrapperPointerDown}
              onPointerMove={handleResizeMove}
              onPointerUp={endViewportGesture}
              onPointerCancel={endViewportGesture}
              style={{ cursor: panCursor }}
            >
              {dropDepth > 0 && (
                <div className="pointer-events-none absolute inset-0 z-50 grid place-items-center bg-black/50">
                  <div className="flex flex-col items-center gap-2 rounded-dialog bg-popover p-6 text-popover-foreground">
                    <ImagePlus />
                    {t('canvas.imageEditor.dropImages')}
                  </div>
                </div>
              )}

              <SourceTools sources={sources} options={options} uploadMedia={images.uploadMedia} />
              <CanvasStage
                viewport={viewport}
                canvasCursor={options.canvasCursor}
                guideLine={gestures.guideLine}
                cropHandles={
                  doc.selectedElement?.type === 'image' && (
                    <CropHandles crop={crop} selected={doc.selectedElement} />
                  )
                }
              >
                <FabricSurface
                  doc={doc}
                  options={options}
                  gestures={gestures}
                  layers={layers}
                  viewport={viewport}
                  cropping={Boolean(crop.imageCrop)}
                  imageCache={images.imageCache}
                />
                {activeTool === 'pen' && (
                  <PenControls
                    doc={doc}
                    pen={pen}
                    getPointerFromEvent={viewport.getPointerFromEvent}
                  />
                )}
              </CanvasStage>

              <div className="pointer-events-none absolute inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-40 flex flex-col items-center gap-2 md:bottom-[max(1rem,env(safe-area-inset-bottom))]">
                <TooltipProvider disableHoverableContent>
                  <DrawingToolbar
                    doc={doc}
                    options={options}
                    viewport={viewport}
                    onUpload={() => imageInputRef.current?.click()}
                    onPenSelect={() => setPenHint(true)}
                  />
                  <GenerationBar generation={session.generation} />
                </TooltipProvider>
              </div>

              <LayerPanel
                doc={doc}
                layers={layers}
                loadImage={images.loadImage}
                viewportHeight={viewport.viewportSize.height}
                setActiveTool={options.setActiveTool}
              />

              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                multiple
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? [])
                  event.target.value = ''
                  void importFiles(files)
                }}
              />
            </div>

            <SaveDialog
              persistence={persistence}
              downloads={downloads}
              canvasSize={doc.canvasSize}
            />

            {loading && (
              <div className="absolute inset-0 z-[160] flex items-center justify-center bg-black/70 text-foreground">
                <div
                  role="status"
                  className="rounded-content border border-line bg-popover px-6 py-3 text-sm"
                >
                  {t('canvas.imageEditor.processing')}
                </div>
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
