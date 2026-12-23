export type PanelPosition = { x: number; y: number }
export type PanelBounds = { width: number; height: number; panelWidth: number; panelHeight: number }

export function clampPanelPosition(position: PanelPosition, bounds: PanelBounds): PanelPosition {
  return {
    x: Math.max(0, Math.min(position.x, Math.max(0, bounds.width - bounds.panelWidth))),
    y: Math.max(0, Math.min(position.y, Math.max(0, bounds.height - bounds.panelHeight))),
  }
}

export function initialPanelPosition(bounds: PanelBounds, bottomClearance = 86): PanelPosition {
  return clampPanelPosition(
    {
      x: bounds.width - bounds.panelWidth,
      y: bounds.height - bounds.panelHeight - bottomClearance,
    },
    bounds,
  )
}

export function panelWidthLimits(right: number) {
  const max = Math.min(960, Math.max(0, Math.floor(right)))
  return { min: Math.min(360, max), max }
}

export function resizePanelFromLeft(width: number, right: number) {
  const edge = Math.max(0, right)
  const { min, max } = panelWidthLimits(edge)
  const nextWidth = Math.max(min, Math.min(Math.round(width), max))
  return { x: edge - nextWidth, width: nextWidth }
}
