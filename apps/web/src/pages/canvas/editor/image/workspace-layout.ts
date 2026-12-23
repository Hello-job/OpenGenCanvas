export function imageWorkspaceViewport({
  node,
  panelHeight,
  toolbarHeight,
  viewport,
  toolbarWidth = 0,
  panelWidth = 0,
  navigation,
}: {
  node: { x: number; y: number; width: number; height: number }
  panelHeight: number
  toolbarHeight: number
  viewport: { width: number; height: number }
  toolbarWidth?: number
  panelWidth?: number
  navigation?: { right: number; bottom: number }
}) {
  let top = toolbarHeight + 50
  let center = viewport.width / 2
  if (navigation) {
    const contentWidth = Math.max(toolbarWidth, panelWidth)
    const besideNavigation = navigation.right + 12 + contentWidth / 2
    if (besideNavigation <= viewport.width - contentWidth / 2 - 12)
      center = Math.max(center, besideNavigation)
    else top = Math.max(top, navigation.bottom + 46 + toolbarHeight)
  }
  // On narrow screens the left view controls sit above the center dock.
  const bottom = viewport.width < 640 ? 144 : 88
  const space = Math.max(24, viewport.height - top - bottom - panelHeight - 12)
  // Fit the complete editor afresh: a previously zoomed-out canvas must zoom back in.
  const zoom = Math.max(0.1, Math.min(1, space / node.height, (viewport.width - 48) / node.width))
  const nodeTop = top + Math.max(0, (space - node.height * zoom) / 2)
  return {
    zoom,
    x: center - (node.x + node.width / 2) * zoom,
    y: nodeTop - node.y * zoom,
  }
}
