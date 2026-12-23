export const gradientFloorPalettes = {
  original: ['#FF7700', '#FF0055', '#0073FF'],
  silver: ['#aeb8ca', '#737f98', '#3c4e6e'],
  violet: ['#e2a6f4', '#925cdd', '#4668de'],
  ice: ['#9ae4ef', '#4b9cde', '#4657ba'],
  ember: ['#ffb36b', '#e26e88', '#7452bf'],
} as const

export type GradientFloorPalette = keyof typeof gradientFloorPalettes
