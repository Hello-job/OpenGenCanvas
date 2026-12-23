import { gridCells } from './geometry'

export async function exportGridImages(
  url: string,
  xs: number[],
  ys: number[],
  selected: Set<string>,
  signal: AbortSignal,
) {
  const image = new Image()
  image.crossOrigin = 'anonymous'
  image.src = url
  await image.decode()
  signal.throwIfAborted()
  const cells = gridCells(xs, ys, image.naturalWidth, image.naturalHeight).filter((cell) =>
    selected.has(cell.id),
  )
  if (!cells.length || cells.some((cell) => cell.width < 1 || cell.height < 1))
    throw new Error('Invalid grid dimensions')
  const results = []
  for (const cell of cells) {
    signal.throwIfAborted()
    const canvas = document.createElement('canvas')
    canvas.width = cell.width
    canvas.height = cell.height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas unavailable')
    context.drawImage(image, cell.x, cell.y, cell.width, cell.height, 0, 0, cell.width, cell.height)
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (value) => (value ? resolve(value) : reject(new Error('Export failed'))),
        'image/png',
      ),
    )
    signal.throwIfAborted()
    results.push({ ...cell, blob })
  }
  signal.throwIfAborted()
  return results
}
