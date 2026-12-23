import type { DirectorAspectRatio } from '@/types/director'

export type DirectorAspectRatioOption = {
  value: DirectorAspectRatio
  label: string
  width: number
  height: number
}

export const directorAspectRatioOptions: readonly DirectorAspectRatioOption[] = [
  { value: 'auto', label: 'Auto', width: 16, height: 9 },
  { value: '21:9', label: '21:9', width: 21, height: 9 },
  { value: '16:9', label: '16:9', width: 16, height: 9 },
  { value: '4:3', label: '4:3', width: 4, height: 3 },
  { value: '1:1', label: '1:1', width: 1, height: 1 },
  { value: '3:4', label: '3:4', width: 3, height: 4 },
  { value: '9:16', label: '9:16', width: 9, height: 16 },
]

export function getDirectorAspectRatioValue(value: DirectorAspectRatio) {
  if (value === 'auto') return null
  const option = directorAspectRatioOptions.find((candidate) => candidate.value === value)
  return option ? option.width / option.height : null
}
