export type DirectorCropRect = {
  sourceX: number
  sourceY: number
  sourceWidth: number
  sourceHeight: number
}

type Rect = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>

export function getDirectorAspectRatioCrop({
  canvasWidth,
  canvasHeight,
  canvasRect,
  frameRect,
}: {
  canvasWidth: number
  canvasHeight: number
  canvasRect: Rect
  frameRect: Rect
}): DirectorCropRect | null {
  if (
    canvasWidth <= 0 ||
    canvasHeight <= 0 ||
    canvasRect.width <= 0 ||
    canvasRect.height <= 0 ||
    frameRect.width <= 0 ||
    frameRect.height <= 0
  ) {
    return null
  }

  const scaleX = canvasWidth / canvasRect.width
  const scaleY = canvasHeight / canvasRect.height
  const sourceX = Math.max(0, Math.round((frameRect.left - canvasRect.left) * scaleX))
  const sourceY = Math.max(0, Math.round((frameRect.top - canvasRect.top) * scaleY))
  const sourceWidth = Math.min(canvasWidth - sourceX, Math.round(frameRect.width * scaleX))
  const sourceHeight = Math.min(canvasHeight - sourceY, Math.round(frameRect.height * scaleY))

  if (sourceWidth <= 0 || sourceHeight <= 0) return null
  return { sourceX, sourceY, sourceWidth, sourceHeight }
}
