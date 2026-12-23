export function uniformBoundaries(count: number) {
  return Array.from({ length: count + 1 }, (_, index) => index / count)
}

export function moveBoundary(boundaries: number[], index: number, value: number) {
  if (index <= 0 || index >= boundaries.length - 1 || !Number.isFinite(value)) return boundaries
  return boundaries.map((position, i) =>
    i === index
      ? Math.max(boundaries[index - 1] + 0.02, Math.min(boundaries[index + 1] - 0.02, value))
      : position,
  )
}

export function gridCells(xs: number[], ys: number[], width: number, height: number) {
  return ys.slice(0, -1).flatMap((top, row) =>
    xs.slice(0, -1).map((left, column) => {
      const x = Math.round(left * width)
      const y = Math.round(top * height)
      return {
        id: `${row + 1}-${column + 1}`,
        row,
        column,
        x,
        y,
        width: Math.round(xs[column + 1] * width) - x,
        height: Math.round(ys[row + 1] * height) - y,
      }
    }),
  )
}

export function gridSelectionRange(anchor: string, target: string) {
  const [ar, ac] = anchor.split('-').map(Number)
  const [tr, tc] = target.split('-').map(Number)
  const ids: string[] = []
  for (let row = Math.min(ar, tr); row <= Math.max(ar, tr); row++)
    for (let column = Math.min(ac, tc); column <= Math.max(ac, tc); column++)
      ids.push(`${row}-${column}`)
  return ids
}
