export function resolveCoverFlowDragPosition(
  startPosition: number,
  count: number,
  offsetX: number,
  slideSpacing: number,
) {
  if (count < 2 || slideSpacing <= 0) return 0
  return Math.max(0, Math.min(count - 1, startPosition - offsetX / slideSpacing))
}
