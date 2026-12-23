import { videoCinemaMessages as m } from '@/i18n/messages/video-cinema'
import type { CinemaLight, CinemaPalette, CinemaVideo } from '@/pages/canvas/editor/cinema-look'
import { videoPalettes } from '../previews'

export type Page = 'camera' | 'palette' | 'lighting'
export type Lighting = NonNullable<CinemaVideo['lighting']>
export const scenes = ['the-mountain-convent', 'two-days-to-the-horizon', 'the-faded-fresco']
export const featured = Object.entries(m.paletteLabels).flatMap(([name, label]) => {
  const palette = videoPalettes.find((p) => p.name === name)
  return palette ? [{ ...palette, label }] : []
})
export const matchesPalette = (a: CinemaPalette | undefined, b: CinemaPalette) =>
  a?.name === b.name && a.colors.join() === b.colors.join()

// Only the three editable properties are written back when an old light is changed.
export function lightSettings({ color, brightness, diffusion }: CinemaLight): CinemaLight {
  return { color, brightness, diffusion }
}
export const lightingPresets: Record<Lighting, CinemaLight> = {
  'Soft cross': { color: '#ffd9ba', brightness: 55, diffusion: 78 },
  Window: { color: '#c8e6ff', brightness: 67, diffusion: 49 },
  Practicals: { color: '#ffac51', brightness: 82, diffusion: 23 },
  'Overhead fall': { color: '#a0e6e7', brightness: 82, diffusion: 60 },
  'Contre jour': { color: '#99ccff', brightness: 85, diffusion: 52 },
  Silhouette: { color: '#ffbc66', brightness: 97, diffusion: 69 },
}
export const lightingChoices = Object.keys(lightingPresets) as Lighting[]
// Preset artwork only. A custom light never has a user-defined origin.
const presetOrigins: Record<Lighting, string> = {
  'Soft cross': '27% 35%',
  Window: '78% 31%',
  Practicals: '36% 54%',
  'Overhead fall': '48% 18%',
  'Contre jour': '63% 34%',
  Silhouette: '32% 42%',
}
export function lightStyle(light: CinemaLight, preset?: Lighting) {
  const width = 21 + light.diffusion * 0.85
  const height = 50 + light.diffusion * 1.25
  const origin = preset ? presetOrigins[preset] : 'center'
  return {
    opacity: light.brightness / 135,
    background: `radial-gradient(ellipse ${width}% ${height}% at ${origin}, ${light.color}, transparent 94%)`,
  }
}
const film = {
  '35mm Film': 'sepia(.11) contrast(1.07)',
  Modern: 'contrast(1.03) saturate(1.05)',
  '8mm Film': 'sepia(.34) contrast(1.2) saturate(.8)',
  'DV Camcorder': 'contrast(1.13) saturate(.81) hue-rotate(12deg)',
}
const lenses = {
  Anamorphic: 'contrast(1.08) saturate(.96)',
  'Clean Sharp': 'contrast(1.12)',
  'Vintage Anamorphic': 'sepia(.22) contrast(.92)',
  'Warm Vintage': 'sepia(.37) saturate(1.24)',
  'Halation Vintage': 'brightness(1.14) contrast(.88)',
}
const lensZoom = {
  Anamorphic: 1,
  'Clean Sharp': 1.07,
  'Vintage Anamorphic': 1.04,
  'Warm Vintage': 1.13,
  'Halation Vintage': 1.09,
}
const grades = {
  'Twilight Fable': (n) => `contrast(${1 + 0.13 * n}) saturate(${1 + 0.22 * n})`,
  'Nostalgic blue': (n) => `saturate(${1 + 0.17 * n}) hue-rotate(${13 * n}deg)`,
  'Oil & Ochre': (n) => `sepia(${0.47 * n}) contrast(${1 + 0.12 * n})`,
  'The Emerald Ambush': (n) => `hue-rotate(${28 * n}deg) contrast(${1 + 0.1 * n})`,
  'Candy pink': (n) => `brightness(${1 + 0.1 * n}) saturate(${1 + 0.11 * n})`,
  'Black gloss': (n) => `saturate(${1 - 0.8 * n}) contrast(${1 + 0.32 * n})`,
} satisfies Record<keyof typeof m.paletteLabels, (n: number) => string>

function gradeFilter(palette?: CinemaPalette) {
  if (!palette || palette.strength === 0) return
  const preset = featured.find((p) => matchesPalette(palette, p))
  if (!preset) return
  const strength = (palette.strength ?? 100) / 100
  return (
    grades[preset.name as keyof typeof grades](strength) +
    ' brightness(' +
    (1 - 0.08 * strength) +
    ')'
  )
}

export function optics({ camera, lens, aperture }: CinemaVideo, palette?: CinemaPalette) {
  const zoom =
    camera === '8mm Film' ? 1.16 : camera === 'DV Camcorder' ? 1.12 : camera === 'Modern' ? 1.09 : 1
  const blur = aperture === 'f/1.4 Wide Open' ? 6 : aperture === 'f/4 Moderate' ? 1.35 : 0
  return {
    zoom: zoom * (lens ? lensZoom[lens] : 1),
    blur,
    filter:
      [camera && film[camera], lens && lenses[lens], gradeFilter(palette)]
        .filter(Boolean)
        .join(' ') || 'none',
  }
}
export function paletteStyle(palette: CinemaPalette) {
  const colors = palette.colors
  const stops = colors.length === 1 ? [colors[0], colors[0]] : colors
  return {
    background: 'linear-gradient(120deg,' + stops.join(',') + ')',
    opacity: ((palette.strength ?? 100) / 100) * 0.94,
  }
}
