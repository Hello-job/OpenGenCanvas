import { expect, it, vi } from 'vitest'
import { drawEditTransition } from '../rendering/edit-transitions'

it.each([
  ['wipeleft', 300, 0, 100, 200],
  ['wiperight', 0, 0, 100, 200],
  ['wipeup', 0, 150, 400, 50],
  ['wipedown', 0, 0, 400, 50],
] as const)('reveals the incoming picture in the %s direction', (kind, x, y, width, height) => {
  const layer = {
    width: 400,
    height: 200,
  } as HTMLCanvasElement
  const drawImage = vi.fn<CanvasRenderingContext2D['drawImage']>()
  const context = {
    clearRect: vi.fn<CanvasRenderingContext2D['clearRect']>(),
    save: vi.fn<CanvasRenderingContext2D['save']>(),
    restore: vi.fn<CanvasRenderingContext2D['restore']>(),
    drawImage,
  } as unknown as CanvasRenderingContext2D

  drawEditTransition(context, layer, kind, 0.25)

  expect(drawImage).toHaveBeenCalledExactlyOnceWith(layer, x, y, width, height, x, y, width, height)
})

it.each([
  ['slideleft', -100, 0, 300, 0],
  ['slideright', 100, 0, -300, 0],
  ['slideup', 0, -50, 0, 150],
  ['slidedown', 0, 50, 0, -150],
] as const)('moves both frames together for %s', (kind, x, y, inX, inY) => {
  const layer = {
    width: 400,
    height: 200,
  } as HTMLCanvasElement
  const drawImage = vi.fn<CanvasRenderingContext2D['drawImage']>()
  const context = {
    canvas: {},
    clearRect: vi.fn<CanvasRenderingContext2D['clearRect']>(),
    save: vi.fn<CanvasRenderingContext2D['save']>(),
    restore: vi.fn<CanvasRenderingContext2D['restore']>(),
    drawImage,
  } as unknown as CanvasRenderingContext2D
  drawEditTransition(context, layer, kind, 0.25)
  expect(drawImage.mock.calls).toEqual([
    [context.canvas, x, y],
    [layer, inX, inY],
  ])
})
