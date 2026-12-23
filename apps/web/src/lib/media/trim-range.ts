export type MediaTrimRange = [number, number]
export type MediaTrimHandle = 'start' | 'end' | 'move'

export function adjustMediaTrimRange(
  range: MediaTrimRange,
  handle: MediaTrimHandle,
  delta: number,
  duration: number,
  snap: boolean,
  limits?: { min: number; max: number },
): MediaTrimRange {
  const minimum = Math.min(limits?.min ?? 0.1, duration)
  const maximum = Math.min(limits?.max ?? duration, duration)
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
  const target = (value: number) => (snap ? Math.round(value) : value)
  if (handle === 'start')
    return [
      clamp(target(range[0] + delta), Math.max(0, range[1] - maximum), range[1] - minimum),
      range[1],
    ]
  if (handle === 'end')
    return [
      range[0],
      clamp(target(range[1] + delta), range[0] + minimum, Math.min(duration, range[0] + maximum)),
    ]
  const length = range[1] - range[0]
  const start = clamp(target(range[0] + delta), 0, duration - length)
  return [start, start + length]
}
