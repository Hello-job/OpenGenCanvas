import { expect, it } from 'vitest'
import { cubeFile, cubeSize, gradeCube, gradePixels } from '../utils/color-grade'
import { NEUTRAL_CLIP_COLOR } from '../utils/clip-appearance'
import { videoBounds } from '../utils/preview-geometry'
import type { MediaClip } from '../types'

it('uses the same RGB cube for selective red hue in the preview and export', () => {
  const color = {
    ...NEUTRAL_CLIP_COLOR,
    hsl: { red: { hue: 100, saturation: 0, lightness: 0 } },
  }
  const cube = gradeCube(color)
  const data = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255, 120, 120, 120, 255])
  gradePixels({ data, width: 3, height: 1, colorSpace: 'srgb' }, color, cube, {
    x: 0,
    y: 0,
    width: 3,
    height: 1,
  })
  expect([...data]).toEqual([255, 255, 0, 255, 0, 0, 255, 255, 120, 120, 120, 255])
  const lines = cubeFile(color).trim().split('\n')
  expect(lines).toHaveLength(cubeSize ** 3 + 1)
  expect(lines[cubeSize]).toBe('1 1 0')
})
it('keeps legacy uniform scale and supports independent height', () => {
  const clip = {
    source: { width: 200, height: 100 },
    transform: { x: 0.5, y: 0.5, scale: 0.5 },
  } as MediaClip
  expect(videoBounds(clip, 200, 100)).toEqual({
    x: 50,
    y: 25,
    width: 100,
    height: 50,
  })
  expect(videoBounds({ ...clip, transform: { ...clip.transform!, scaleY: 1 } }, 200, 100)).toEqual({
    x: 50,
    y: 0,
    width: 100,
    height: 100,
  })
})

it('samples a Three.js cube in RGB order, persists intensity, and rejects incomplete or oversized grids', async () => {
  const { importGradeLut } = await import('../utils/import-grade-lut')
  const text =
    'TITLE "Swap"\r\nLUT_3D_SIZE 2\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1\n0 0 0\n0 0 1\n0 1 0\n0 1 1\n1 0 0\n1 0 1\n1 1 0\n1 1 1'
  const lut = importGradeLut('swap.cube', text)
  const c = {
    ...NEUTRAL_CLIP_COLOR,
    formulaVersion: 1 as const,
    lut: { ...lut, intensity: 50 },
  }
  const cube = gradeCube(JSON.parse(JSON.stringify(c)))
  expect(Array.from(cube.slice((cubeSize - 1) * 3, cubeSize * 3))).toEqual([0.5, 0, 0.5])
  expect(cubeFile(c).split('\n')[cubeSize]).toBe('0.5 0 0.5')
  expect(() => importGradeLut('bad.cube', text.slice(0, -6))).toThrow('Invalid 3D LUT')
  expect(() => importGradeLut('bad.cube', 'LUT_3D_SIZE 999999')).toThrow('Invalid 3D LUT')
})
it('grades new clips in linear light, turns red by 30 degrees and preserves neutral grays', () => {
  const color = { ...NEUTRAL_CLIP_COLOR, formulaVersion: 1 as const }
  const cube = gradeCube({ ...color, exposure: 1 })
  const gray = ((cubeSize ** 3 - 1) / 2) * 3
  expect(cube[gray]).toBeCloseTo(0.68584, 4)
  const hue = gradeCube({
    ...color,
    hsl: { red: { hue: 100, saturation: 0, lightness: 0 } },
  })
  expect(Array.from(hue.slice((cubeSize - 1) * 3, cubeSize * 3))).toEqual([1, 0.5, 0])
  expect(hue[gray]).toBeCloseTo(0.5)
})

it('keeps every built-in grade portable and shares its intensity with exported cubes', async () => {
  const { builtinGrades } = await import('../utils/builtin-grades')
  expect(new Set(builtinGrades.map((p) => p.id)).size).toBe(42)
  expect(new Set(builtinGrades.map((p) => p.name)).size).toBe(42)
  for (const { color } of builtinGrades) {
    expect(color.lut.palette).toHaveLength(7)
    expect(color.lut.intensity).toBe(50)
    expect(color.lut.palette.every(Number.isInteger)).toBe(true)
  }
  const preset = (name: string, intensity: number) => {
    const { color } = builtinGrades.find((p) => p.name === name)!
    return JSON.parse(JSON.stringify({ ...color, lut: { ...color.lut, intensity } }))
  }
  const red = (cubeSize - 1) * 3
  const sample = (name: string, n: number, i = red) =>
    Array.from(gradeCube(preset(name, n)).slice(i, i + 3))
  expect(sample('经典黑白', 0)).toEqual([1, 0, 0])
  const [r, g, b] = sample('经典黑白', 100)
  expect(r).toBeCloseTo(g)
  expect(g).toBeCloseTo(b)
  expect(sample('经典黑白', 50)[0]).toBeCloseTo((1 + r) / 2)
  const mid = ((cubeSize ** 3 - 1) * 3) / 2
  const cold = sample('深夜冷蓝', 50, mid),
    warm = sample('麦田金', 50, mid)
  expect(cold[2]).toBeGreaterThan(cold[0])
  expect(warm[0]).toBeGreaterThan(warm[2])
  const rows = cubeFile(preset('深夜冷蓝', 50)).split('\n')
  const exported = rows[1 + mid / 3].split(' ').map(Number)
  exported.forEach((v, k) => expect(v).toBeCloseTo(cold[k], 5))
})
