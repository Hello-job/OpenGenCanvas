import { describe, expect, it } from 'vitest'
import {
  fitCropFrame,
  fitRectToAspectRatio,
  resizeCropFrame,
} from '@/pages/canvas/editor/image/crop/geometry'

describe('crop geometry', () => {
  it('resolves the visible image area inside a wider media element', () => {
    expect(fitRectToAspectRatio({ left: 100, top: 40, width: 400, height: 400 }, 16 / 9)).toEqual({
      left: 100,
      top: 127.5,
      width: 400,
      height: 225,
    })
  })

  it('resolves the visible image area inside a taller media element', () => {
    expect(fitRectToAspectRatio({ left: 100, top: 40, width: 400, height: 300 }, 1)).toEqual({
      left: 150,
      top: 40,
      width: 300,
      height: 300,
    })
  })

  it('lets the original-ratio frame cover the complete image', () => {
    expect(fitCropFrame({ width: 400, height: 300 }, 4 / 3)).toEqual({
      width: 400,
      height: 300,
    })
  })

  it('maximizes a selected ratio against the image width or height', () => {
    expect(fitCropFrame({ width: 400, height: 300 }, 1)).toEqual({
      width: 300,
      height: 300,
    })
    expect(fitCropFrame({ width: 300, height: 500 }, 16 / 9)).toEqual({
      width: 300,
      height: 168.75,
    })
    expect(fitCropFrame({ width: 500, height: 300 }, 9 / 16)).toEqual({
      width: 168.75,
      height: 300,
    })
  })

  it('moves only the dragged edge and keeps its opposite edge fixed', () => {
    const frame = { left: 100, top: 50, width: 200, height: 150 }
    const bounds = { width: 400, height: 300 }

    expect(
      resizeCropFrame({
        frame,
        bounds,
        handle: 'mr',
        deltaX: 50,
        deltaY: 40,
      }),
    ).toEqual({ left: 100, top: 50, width: 250, height: 150 })
    expect(
      resizeCropFrame({
        frame,
        bounds,
        handle: 'tm',
        deltaX: 40,
        deltaY: 30,
      }),
    ).toEqual({ left: 100, top: 80, width: 200, height: 120 })
  })

  it('resizes a corner proportionally from the opposite corner', () => {
    expect(
      resizeCropFrame({
        frame: { left: 100, top: 50, width: 200, height: 100 },
        bounds: { width: 500, height: 400 },
        handle: 'br',
        deltaX: 100,
        deltaY: 10,
      }),
    ).toEqual({
      left: 100,
      top: 50,
      width: 300,
      height: 150,
    })
  })

  it('keeps resized frames inside the source image', () => {
    expect(
      resizeCropFrame({
        frame: { left: 100, top: 50, width: 200, height: 100 },
        bounds: { width: 500, height: 400 },
        handle: 'br',
        deltaX: 1000,
        deltaY: 1000,
      }),
    ).toEqual({
      left: 100,
      top: 50,
      width: 400,
      height: 200,
    })
  })
})
