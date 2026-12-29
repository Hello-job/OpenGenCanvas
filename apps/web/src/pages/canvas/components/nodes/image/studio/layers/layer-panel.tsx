import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
} from '@/pages/canvas/components/nodes/image/studio/menus'
import {
  ArrowDownToLine,
  ArrowUpToLine,
  ChevronDown,
  ChevronUp,
  Copy,
  Lock,
  Trash2,
  Unlock,
} from 'lucide-react'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { EditorSession } from '../use-editor-session'
import { useLayerThumbnails } from './use-layer-thumbnails'
import { useLayerList } from './use-layer-list'

export function LayerPanel({
  doc,
  layers,
  loadImage,
  viewportHeight,
  setActiveTool,
}: Pick<EditorSession, 'doc' | 'layers'> & {
  loadImage: EditorSession['images']['loadImage']
  viewportHeight: number
  setActiveTool: EditorSession['options']['setActiveTool']
}) {
  const { t } = useI18n()
  const { elements, background, selectedIds, toggleSelection, setSelectedId } = doc
  const { snapshot } = doc.history
  const {
    moveLayerToIndex,
    duplicateLayer,
    moveLayerUp,
    moveLayerDown,
    toggleLayerLock,
    deleteLayer,
  } = layers
  const list = useLayerList(elements, snapshot, moveLayerToIndex)
  const { layerListRef, layerScroll, draggingLayerId, dragOverLayerId, dragLayerOffsetY } = list
  const layerThumbs = useLayerThumbnails(elements, background, loadImage)
  return (
    <aside
      className="pointer-events-none absolute top-1/2 right-2 z-40 -translate-y-1/2 sm:right-6"
      data-pan-ignore="true"
    >
      <div className="pointer-events-auto flex min-h-48 w-12 flex-col gap-2 rounded-[8px] border border-zinc-700 bg-zinc-800 p-1 sm:min-h-[min(20rem,42dvh)] sm:w-16">
        <div className="flex justify-center">
          <button
            type="button"
            className={cn(
              'grid size-8 place-items-center text-gray-300 transition-opacity',
              layerScroll.canUp ? 'opacity-100' : 'opacity-40',
            )}
            onClick={() => {
              layerListRef.current?.scrollBy({
                top: -120,
                behavior: 'smooth',
              })
            }}
            disabled={!layerScroll.canUp}
          >
            <ChevronUp size={14} />
          </button>
        </div>
        <ul
          ref={layerListRef}
          className="image-editor-layer-list flex min-h-24 flex-1 flex-col gap-2 overflow-x-hidden overflow-y-auto"
          style={{
            maxHeight: Math.max(220, viewportHeight - 392),
            scrollbarWidth: 'none',
            msOverflowStyle: 'none',
          }}
          onPointerMove={list.dragMove}
          onPointerUp={list.dragEnd}
          onPointerCancel={list.dragEnd}
          onWheel={(event) => {
            event.stopPropagation()
          }}
        >
          {elements
            .slice()
            .reverse()
            .map((el, index) => {
              const isLocked = el.locked === true
              return (
                <li
                  key={el.id}
                  data-layer-id={el.id}
                  className={cn(draggingLayerId === el.id && 'relative z-10')}
                  style={
                    draggingLayerId === el.id
                      ? {
                          transform: `translateY(${dragLayerOffsetY}px)`,
                          transition: 'none',
                        }
                      : undefined
                  }
                >
                  <ContextMenu>
                    <ContextMenuTrigger asChild>
                      <button
                        type="button"
                        aria-pressed={selectedIds.includes(el.id)}
                        aria-label={
                          el.type === 'text' && el.text.trim()
                            ? el.text
                            : t('canvas.imageEditor.layerNumber', {
                                number: elements.length - index,
                              })
                        }
                        onPointerDown={(event) => {
                          if (!isLocked) list.dragStart(event, el.id)
                        }}
                        onClick={(event) => {
                          if (isLocked || list.wasDragClick(event)) return
                          setActiveTool('selection')
                          if (event.shiftKey) toggleSelection(el.id)
                          else setSelectedId(el.id)
                        }}
                        className={cn(
                          'w-full cursor-pointer',
                          isLocked && 'cursor-not-allowed opacity-70',
                        )}
                      >
                        <div
                          className={cn(
                            'relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-control border-2',
                            'bg-[linear-gradient(45deg,#1f2026_25%,#17181c_25%,#17181c_50%,#1f2026_50%,#1f2026_75%,#17181c_75%,#17181c_100%)]',
                            'bg-[length:12px_12px]',
                            selectedIds.includes(el.id) ? 'border-white/80' : 'border-transparent',
                            draggingLayerId === el.id && 'border-white',
                            dragOverLayerId === el.id &&
                              draggingLayerId &&
                              draggingLayerId !== el.id &&
                              'border-selection',
                          )}
                        >
                          {layerThumbs[el.id] ? (
                            <img
                              src={layerThumbs[el.id]}
                              alt=""
                              className="h-full w-full object-cover"
                              draggable={false}
                            />
                          ) : (
                            <span className="text-[10px] text-muted-foreground">{el.type}</span>
                          )}
                          {isLocked && (
                            <div className="absolute top-0.5 right-0.5 flex size-3.5 items-center justify-center rounded bg-black/60">
                              <Lock className="h-2.5 w-2.5 text-yellow-400" />
                            </div>
                          )}
                        </div>
                      </button>
                    </ContextMenuTrigger>
                    <ContextMenuContent className="z-(--ui-z-overlay-popover)">
                      <ContextMenuItem onSelect={() => duplicateLayer(el.id)}>
                        <Copy />
                        {t('canvas.imageEditor.duplicateLayer')}
                      </ContextMenuItem>
                      <ContextMenuItem
                        disabled={el === elements.at(-1)}
                        onSelect={() => moveLayerUp(el.id)}
                      >
                        <ChevronUp />
                        {t('canvas.imageEditor.raiseLayer')}
                      </ContextMenuItem>
                      <ContextMenuItem
                        disabled={el === elements[0]}
                        onSelect={() => moveLayerDown(el.id)}
                      >
                        <ChevronDown />
                        {t('canvas.imageEditor.lowerLayer')}
                      </ContextMenuItem>
                      <ContextMenuItem
                        disabled={el === elements.at(-1)}
                        onSelect={() => {
                          snapshot()
                          moveLayerToIndex(el.id, elements.length - 1)
                        }}
                      >
                        <ArrowUpToLine />
                        {t('canvas.imageEditor.front')}
                      </ContextMenuItem>
                      <ContextMenuItem
                        disabled={el === elements[0]}
                        onSelect={() => {
                          snapshot()
                          moveLayerToIndex(el.id, 0)
                        }}
                      >
                        <ArrowDownToLine />
                        {t('canvas.imageEditor.back')}
                      </ContextMenuItem>
                      <ContextMenuItem onSelect={() => toggleLayerLock(el.id)}>
                        {isLocked ? <Unlock /> : <Lock />}
                        {t(
                          isLocked
                            ? 'canvas.imageEditor.unlockLayer'
                            : 'canvas.imageEditor.lockLayer',
                        )}
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                      <ContextMenuItem
                        className="text-destructive"
                        disabled={isLocked}
                        onSelect={() => deleteLayer(el.id)}
                      >
                        <Trash2 />
                        {t('canvas.imageEditor.deleteLayer')}
                      </ContextMenuItem>
                    </ContextMenuContent>
                  </ContextMenu>
                </li>
              )
            })}
        </ul>
        <div className="flex justify-center">
          <button
            type="button"
            className={cn(
              'grid size-8 place-items-center text-gray-300 transition-opacity',
              layerScroll.canDown ? 'opacity-100' : 'opacity-40',
            )}
            onClick={() => {
              layerListRef.current?.scrollBy({
                top: 120,
                behavior: 'smooth',
              })
            }}
            disabled={!layerScroll.canDown}
          >
            <ChevronDown size={14} />
          </button>
        </div>
      </div>
    </aside>
  )
}
