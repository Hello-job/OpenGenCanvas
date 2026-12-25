import { expect, it } from 'vitest'
import { recommendExportResolution } from '../utils/export-recommendation'

it.each([
  [{ deviceMemory: 2, hardwareConcurrency: 16 }, 480],
  [{ deviceMemory: 8, hardwareConcurrency: 2 }, 480],
  [{ deviceMemory: 4, hardwareConcurrency: 8 }, 720],
  [{ deviceMemory: 8, hardwareConcurrency: 4 }, 720],
  [{ deviceMemory: 8, hardwareConcurrency: 8 }, 1080],
  [{ deviceMemory: 32, hardwareConcurrency: 16 }, 1080],
  [{ hardwareConcurrency: 16 }, 720],
  [{ deviceMemory: 8 }, 720],
  [{}, 720],
  [{ deviceMemory: NaN, hardwareConcurrency: Infinity }, 720],
  [{ deviceMemory: 0, hardwareConcurrency: -1 }, 720],
] as const)('suggests a resolution conservatively for %j', (hints, expected) => {
  expect(recommendExportResolution(hints)).toBe(expected)
})
