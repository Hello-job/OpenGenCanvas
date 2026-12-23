import { describe, expect, it } from 'vitest'

import { getDirectorAspectRatioCrop } from '@/pages/canvas/director/utils/aspect-ratio-crop'

describe('导演台画面比例裁切', () => {
  it('按居中的竖屏画框换算 WebGL 像素', () => {
    expect(
      getDirectorAspectRatioCrop({
        canvasWidth: 2400,
        canvasHeight: 1600,
        canvasRect: { left: 100, top: 50, width: 1200, height: 800 },
        frameRect: { left: 475, top: 50, width: 450, height: 800 },
      }),
    ).toEqual({
      sourceX: 750,
      sourceY: 0,
      sourceWidth: 900,
      sourceHeight: 1600,
    })
  })

  it('没有有效画框尺寸时不裁切', () => {
    expect(
      getDirectorAspectRatioCrop({
        canvasWidth: 2400,
        canvasHeight: 1600,
        canvasRect: { left: 0, top: 0, width: 1200, height: 800 },
        frameRect: { left: 0, top: 0, width: 0, height: 0 },
      }),
    ).toBeNull()
  })
})
