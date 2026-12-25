import { expect, it } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import {
  getDirectorFrame,
  resizeDirectorFrame,
  applyCameraCrop,
  cameraCrop,
  DEFAULT_FRAME_SCALE,
} from '../utils/camera-framing'

it('取景框居中并保持指定画幅', () => {
  const frame = getDirectorFrame(1512, 779, 16 / 9)
  expect(frame.width / frame.height).toBeCloseTo(16 / 9)
  expect(frame.x + frame.width / 2).toBeCloseTo(756)
  expect(frame.y + frame.height / 2).toBeCloseTo(389.5)
})
it('自由画幅在竖屏和小窗中按比例复现，并限制在视口内', () => {
  const crop = { centerX: 1, centerY: 0, scale: 0.72, aspect: 0.8 }
  const frame = getDirectorFrame(350, 600, null, crop)
  expect(frame.x + frame.width).toBeCloseTo(350)
  expect(frame.y).toBe(0)
  expect(frame.width / frame.height).toBeCloseTo(0.8)
  const small = getDirectorFrame(175, 300, null, crop)
  expect(small.x).toBeCloseTo(frame.x / 2)
  expect(small.height).toBeCloseTo(frame.height / 2)
})

it.each(['nw', 'ne', 'sw', 'se'] as const)(
  '固定画幅的 %s 角缩放保留对角锚点，且不溢出视口',
  (corner) => {
    const before = { x: 50, y: 20, width: 320, height: 180 }
    const bounds = { width: 500, height: 270 }
    for (const delta of [-1000, 20, 1000]) {
      const after = resizeDirectorFrame(before, bounds, corner, delta, -delta, 16 / 9)
      const anchorX = corner.endsWith('w') ? after.x + after.width : after.x
      const anchorY = corner.startsWith('n') ? after.y + after.height : after.y
      expect(anchorX).toBeCloseTo(corner.endsWith('w') ? 370 : 50)
      expect(anchorY).toBeCloseTo(corner.startsWith('n') ? 200 : 20)
      expect(after.width / after.height).toBeCloseTo(16 / 9)
      expect(after.x).toBeGreaterThanOrEqual(0)
      expect(after.y).toBeGreaterThanOrEqual(0)
      expect(after.x + after.width).toBeLessThanOrEqual(bounds.width)
      expect(after.y + after.height).toBeLessThanOrEqual(bounds.height)
    }
  },
)

it('自动画幅允许只拖宽一个机位', () => {
  expect(
    resizeDirectorFrame(
      { x: 20, y: 20, width: 240, height: 160 },
      { width: 500, height: 300 },
      'se',
      40,
      0,
      null,
    ),
  ).toEqual({ x: 20, y: 20, width: 280, height: 160 })
})

it.each([16 / 9, 9 / 16, null])('预览和导出按取景框内的实际位置投影，画幅为 %s', (aspect) => {
  const width = 1260,
    height = 707
  const framing = { centerX: 0.61, centerY: 0.43, scale: 0.67, aspect: 1.4 }
  const frame = getDirectorFrame(width, height, aspect, framing)
  const viewport = new PerspectiveCamera(46, width / height)
  viewport.zoom = DEFAULT_FRAME_SCALE
  viewport.updateProjectionMatrix()
  const output = new PerspectiveCamera(46, frame.width / frame.height)
  applyCameraCrop(output, cameraCrop(width / height, aspect, framing))
  for (const point of [new Vector3(0, 0, -4), new Vector3(0.8, 0.9, -4)]) {
    const screen = point.clone().project(viewport)
    const cropped = point.clone().project(output)
    expect(((1 + cropped.x) * frame.width) / 2).toBeCloseTo(
      ((1 + screen.x) * width) / 2 - frame.x,
      5,
    )
    expect(((1 - cropped.y) * frame.height) / 2).toBeCloseTo(
      ((1 - screen.y) * height) / 2 - frame.y,
      5,
    )
  }
})
