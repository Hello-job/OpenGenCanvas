import React from 'react'
import { cn } from '@openmera/ui/lib/utils'
import type { EditorSession } from '../use-editor-session'
import { HANDLE_PADDING } from './use-stage-viewport'

export function CanvasStage({
  viewport,
  canvasCursor,
  guideLine,
  children,
  cropHandles,
}: {
  viewport: EditorSession['viewport']
  canvasCursor: string
  guideLine: EditorSession['gestures']['guideLine']
  children: React.ReactNode
  cropHandles: React.ReactNode
}) {
  const {
    fitAnimating,
    isCanvasResizing,
    viewOffset,
    viewScale,
    displayWidth,
    displayHeight,
    effectiveOffset,
    canvasContainerRef,
    handleResizeStart,
  } = viewport
  return (
    <div className="absolute inset-0">
      <div
        className={cn(
          'absolute top-0 left-0',
          fitAnimating && !isCanvasResizing && 'transition-transform duration-300 ease-out',
        )}
        style={{
          transform: `translate(${viewOffset.x}px, ${viewOffset.y}px) scale(${viewScale})`,
          transformOrigin: 'top left',
        }}
      >
        <div
          className="relative"
          data-pan-zone="true"
          style={{
            width: displayWidth + HANDLE_PADDING * 2,
            height: displayHeight + HANDLE_PADDING * 2,
          }}
        >
          <div
            className="absolute"
            style={{
              left: HANDLE_PADDING + effectiveOffset.x,
              top: HANDLE_PADDING + effectiveOffset.y,
              width: displayWidth,
              height: displayHeight,
            }}
          >
            <div
              className="relative overflow-hidden bg-neutral-800 bg-[radial-gradient(#525252_1px,transparent_1px)] bg-size-[20px_20px] outline outline-white/10"
              style={{
                width: displayWidth,
                height: displayHeight,
                cursor: canvasCursor,
              }}
              data-canvas-area="true"
              ref={canvasContainerRef}
            >
              {children}

              {/* 蓝色参考线 - 按住 shift 绘制直线/箭头时显示 */}
              {guideLine && (
                <>
                  {guideLine.type === 'horizontal' && (
                    <div
                      className="pointer-events-none absolute"
                      style={{
                        left: 0,
                        top: guideLine.y,
                        width: '100%',
                        height: 0,
                        borderTop: '1px dashed #3b82f6',
                        zIndex: 9999,
                      }}
                    />
                  )}
                  {guideLine.type === 'vertical' && (
                    <div
                      className="pointer-events-none absolute"
                      style={{
                        left: guideLine.x,
                        top: 0,
                        width: 0,
                        height: '100%',
                        borderLeft: '1px dashed #3b82f6',
                        zIndex: 9999,
                      }}
                    />
                  )}
                </>
              )}
            </div>
            <div
              className="absolute -top-5 left-1/2 h-3 w-1/4 min-w-16 -translate-x-1/2 cursor-ns-resize rounded-full bg-selection"
              onPointerDown={(event) => handleResizeStart('top', event)}
            />
            <div
              className="absolute -bottom-5 left-1/2 h-3 w-1/4 min-w-16 -translate-x-1/2 cursor-ns-resize rounded-full bg-selection"
              onPointerDown={(event) => handleResizeStart('bottom', event)}
            />
            <div
              className="absolute top-1/2 -right-5 h-1/4 min-h-16 w-3 -translate-y-1/2 cursor-ew-resize rounded-full bg-selection"
              onPointerDown={(event) => handleResizeStart('right', event)}
            />
            <div
              className="absolute top-1/2 -left-5 h-1/4 min-h-16 w-3 -translate-y-1/2 cursor-ew-resize rounded-full bg-selection"
              onPointerDown={(event) => handleResizeStart('left', event)}
            />

            {cropHandles}
          </div>
        </div>
      </div>
    </div>
  )
}
