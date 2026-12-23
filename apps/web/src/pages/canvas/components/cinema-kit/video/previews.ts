import type { CinemaVideo } from '@/pages/canvas/editor/cinema-look'

type VideoOption = NonNullable<CinemaVideo[Exclude<keyof CinemaVideo, 'lights'>]>
export const mediaRoot = '/canvas/cinema/'
export const clip = (file: string) => mediaRoot + file + '.mp4'
export const poster = (file: string) => mediaRoot + file + '.webp'
export const previews: Record<VideoOption, string> = {
  Epic: 'epic',
  Drama: 'drama',
  Noir: 'noir',
  Comedy: 'comedy',
  Horror: 'horror',
  Action: 'action',
  '1960s': '1960s',
  '1980s': '1980s',
  '1990s': '1990s',
  '2000s': '2000s',
  '2020s': '2020s',
  Chaotic: 'chaotic',
  Dynamic: 'dynamic',
  Calm: 'calm',
  'Single shot': 'single-shot',
  Modern: 'modern',
  '35mm Film': '35mm',
  '8mm Film': '8mm',
  'DV Camcorder': 'dv',
  'Clean Sharp': 'sharp',
  Anamorphic: 'anamorphic',
  'Vintage Anamorphic': 'vintage',
  'Warm Vintage': 'warm',
  'Halation Vintage': 'halation',
  'f/1.4 Wide Open': 'wide',
  'f/4 Moderate': 'moderate',
  'f/11 Deep Focus': 'deep',
  Silhouette: 'silhouette',
  Practicals: 'practicals',
  Window: 'window',
  'Overhead fall': 'overhead',
  'Contre jour': 'contre-jour',
  'Soft cross': 'soft-cross',
}

const paletteRows = [
  ['Lime Jam', '3b5c86 2e4c76 47481e 87775c 6584a0 7e8230 c3b598 9faa48'],
  ['Candy pink', 'eeb9d1 211a1c bd979e 70554f 4b2d2c ecbab6 a35e5d 8c1d53'],
  ['Film colors', '434a33 616c52 dbdbdf 848465 416495 cfbe80 9ab3ad 2f4866'],
  ['Soft palette', '837e77 9e9a95 d5d3d3 867167 9f8277 554a3e'],
  ['Black gloss', '040302 0e0c09 3d352f 837c75 1c1915 584d43 a08e7d'],
  ['Nostalgic blue', '204587 234f98 a93232 667ca2 ece1e6 c79690'],
  ['Static Noon', '0c0c0c 4e4f51 c1c2c2 ededed'],
  ['Twilight Fable', '764019 040605 5d4623 36797f b2a24a 88b2c9 f3f4ea'],
  ['Back Row Kissing Seats', '881913 070405 1a4388 b26a38 2da744 846e69 c4c7d2'],
  ['On the Other Side of the Porthole', 'b82d1c 090709 474548 933542 71726e 9dbbd8 a3cba9'],
  ['The Emerald Ambush', '1d481b 101210 3c4c7b 3d703b 959b87 bebec1 f0f7f0'],
  ['Highway Standoff', '0f1c79 0d110c 69351a 215ca7 867660 beb389 eee6c2'],
  ['The Faded Fresco', 'b8b592 14120e 6d443e 646864 8c877d b4b8a1 c9e1c7'],
  ['Oil & Ochre', '8d7941 0d0d0a 524628 6d6932 93896f d0a681 e1dcc8'],
  ['The Mountain Convent', '942417 0a0a07 464d47 405e2d 7e8079 b29e73 c6d7de'],
  ['Ghost in the Code', '638a63 040605 664836 696747 928363 b8ad9a e6ebe9'],
  ['Pink Velvet', '9f140b 0d0c0f 205279 3078a3 7f818d dda780 efdcd5'],
  ['Two Days to the Horizon', '988357 060805 55482c 696c53 828767 a7baa6 e2e5cb'],
  ['Industrial Fog', '561b11 121012 4d4840 5d5857 7f8180 adb2b1 ccced0'],
]
export const videoPalettes = paletteRows.map(([name, colors]) => ({
  name,
  colors: colors.split(' ').map((value) => '#' + value),
  cover: poster('palette/' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-')),
}))
