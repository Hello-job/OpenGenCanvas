export const MAX_VIDEO_COUNT = 4

// Older canvases can store up to eight candidates. Cap the effective count
// without modifying the document when it opens.
export function videoGenerationCount(value = 1) {
  return Number.isInteger(value) && value > 0 ? Math.min(value, MAX_VIDEO_COUNT) : 1
}
