// Adapted from tamen-web image/tools/crop/utils/crop-geometry.ts; see docs/ui-components.md.
export interface CropRect {
  left: number
  top: number
  width: number
  height: number
}

export interface CropSize {
  width: number
  height: number
}

export type CropResizeHandle = 'tl' | 'tm' | 'tr' | 'ml' | 'mr' | 'bl' | 'bm' | 'br'

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

export function fitRectToAspectRatio(bounds: CropRect, aspectRatio: number): CropRect {
  const safeRatio = aspectRatio > 0 ? aspectRatio : 1
  const boundsRatio = bounds.width / Math.max(1, bounds.height)

  if (boundsRatio > safeRatio) {
    const width = bounds.height * safeRatio
    return {
      left: bounds.left + (bounds.width - width) / 2,
      top: bounds.top,
      width,
      height: bounds.height,
    }
  }

  const height = bounds.width / safeRatio
  return {
    left: bounds.left,
    top: bounds.top + (bounds.height - height) / 2,
    width: bounds.width,
    height,
  }
}

export function fitCropFrame(bounds: CropSize, aspectRatio: number, scale = 1): CropSize {
  const safeRatio = aspectRatio > 0 ? aspectRatio : 1
  const safeScale = Math.min(1, Math.max(0, scale))
  const maxWidth = bounds.width * safeScale
  const maxHeight = bounds.height * safeScale
  let width = maxWidth
  let height = width / safeRatio

  if (height > maxHeight) {
    height = maxHeight
    width = height * safeRatio
  }

  return { width, height }
}

export function resizeCropFrame({
  frame,
  bounds,
  handle,
  deltaX,
  deltaY,
  minSize = 80,
  aspectRatio: lockedAspectRatio,
}: {
  frame: CropRect
  bounds: CropSize
  handle: CropResizeHandle
  deltaX: number
  deltaY: number
  minSize?: number
  aspectRatio?: number
}): CropRect {
  const isLeft = handle === 'tl' || handle === 'ml' || handle === 'bl'
  const isRight = handle === 'tr' || handle === 'mr' || handle === 'br'
  const isTop = handle === 'tl' || handle === 'tm' || handle === 'tr'
  const isBottom = handle === 'bl' || handle === 'bm' || handle === 'br'
  const isHorizontalEdge = handle === 'ml' || handle === 'mr'
  const isVerticalEdge = handle === 'tm' || handle === 'bm'

  if (isHorizontalEdge) {
    const fixedEdge = isLeft ? frame.left + frame.width : frame.left
    const availableWidth = isLeft ? fixedEdge : bounds.width - fixedEdge
    if (lockedAspectRatio) {
      const centerY = frame.top + frame.height / 2
      const maxHeight = 2 * Math.min(centerY, bounds.height - centerY)
      const maxWidth = Math.min(availableWidth, maxHeight * lockedAspectRatio)
      const width = clamp(
        frame.width + (isLeft ? -deltaX : deltaX),
        Math.min(maxWidth, Math.max(minSize, minSize * lockedAspectRatio)),
        maxWidth,
      )
      const height = width / lockedAspectRatio
      return {
        left: isLeft ? fixedEdge - width : fixedEdge,
        top: centerY - height / 2,
        width,
        height,
      }
    }
    const safeMinWidth = Math.min(minSize, availableWidth)
    const movingEdge = isLeft
      ? clamp(frame.left + deltaX, 0, fixedEdge - safeMinWidth)
      : clamp(frame.left + frame.width + deltaX, fixedEdge + safeMinWidth, bounds.width)

    return {
      ...frame,
      left: isLeft ? movingEdge : frame.left,
      width: Math.abs(fixedEdge - movingEdge),
    }
  }

  if (isVerticalEdge) {
    const fixedEdge = isTop ? frame.top + frame.height : frame.top
    const availableHeight = isTop ? fixedEdge : bounds.height - fixedEdge
    if (lockedAspectRatio) {
      const centerX = frame.left + frame.width / 2
      const maxWidth = 2 * Math.min(centerX, bounds.width - centerX)
      const maxHeight = Math.min(availableHeight, maxWidth / lockedAspectRatio)
      const height = clamp(
        frame.height + (isTop ? -deltaY : deltaY),
        Math.min(maxHeight, Math.max(minSize, minSize / lockedAspectRatio)),
        maxHeight,
      )
      const width = height * lockedAspectRatio
      return {
        left: centerX - width / 2,
        top: isTop ? fixedEdge - height : fixedEdge,
        width,
        height,
      }
    }
    const safeMinHeight = Math.min(minSize, availableHeight)
    const movingEdge = isTop
      ? clamp(frame.top + deltaY, 0, fixedEdge - safeMinHeight)
      : clamp(frame.top + frame.height + deltaY, fixedEdge + safeMinHeight, bounds.height)

    return {
      ...frame,
      top: isTop ? movingEdge : frame.top,
      height: Math.abs(fixedEdge - movingEdge),
    }
  }

  const aspectRatio = lockedAspectRatio ?? frame.width / Math.max(1, frame.height)
  const anchorX = isLeft ? frame.left + frame.width : frame.left
  const anchorY = isTop ? frame.top + frame.height : frame.top
  const widthFromPointer = frame.width + (isRight ? deltaX : -deltaX)
  const heightFromPointer = frame.height + (isBottom ? deltaY : -deltaY)
  const relativeWidthChange = Math.abs(widthFromPointer - frame.width) / Math.max(1, frame.width)
  const relativeHeightChange =
    Math.abs(heightFromPointer - frame.height) / Math.max(1, frame.height)
  const requestedWidth =
    relativeWidthChange >= relativeHeightChange ? widthFromPointer : heightFromPointer * aspectRatio
  const maxWidthFromBounds = isLeft ? anchorX : bounds.width - anchorX
  const maxHeightFromBounds = isTop ? anchorY : bounds.height - anchorY
  const maxWidth = Math.max(0, Math.min(maxWidthFromBounds, maxHeightFromBounds * aspectRatio))
  const minWidth = Math.min(maxWidth, Math.max(minSize, minSize * aspectRatio))
  const width = clamp(requestedWidth, minWidth, maxWidth)
  const height = width / aspectRatio

  return {
    left: isLeft ? anchorX - width : anchorX,
    top: isTop ? anchorY - height : anchorY,
    width,
    height,
  }
}
