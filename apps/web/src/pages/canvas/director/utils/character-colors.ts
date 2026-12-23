import type { DirectorSceneObject } from '@/types/director'

export const DEFAULT_DIRECTOR_CHARACTER_COLOR = '#4F8EF7'

const CHARACTER_COLOR_PALETTE = [
  DEFAULT_DIRECTOR_CHARACTER_COLOR,
  '#E0524D',
  '#E91E63',
  '#F2A900',
  '#9C4DCC',
  '#12B886',
  '#00B8D9',
  '#FF7A45',
] as const

export function getNextDirectorCharacterColor(objects: readonly DirectorSceneObject[]) {
  const characters = objects.filter((object) => object.kind === 'character')
  const usedColors = new Set(characters.map((object) => object.color))
  return (
    CHARACTER_COLOR_PALETTE.find((color) => !usedColors.has(color)) ??
    CHARACTER_COLOR_PALETTE[characters.length % CHARACTER_COLOR_PALETTE.length]
  )
}
