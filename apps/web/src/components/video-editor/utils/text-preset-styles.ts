import type { TextClip } from '../types'
export type TitleStyle = Pick<
  TextClip,
  | 'presetId'
  | 'textOpacity'
  | 'highlightOpacity'
  | 'highlightBackgroundOpacity'
  | 'fontSize'
  | 'color'
  | 'fontFamily'
  | 'fontWeight'
  | 'letterSpacing'
  | 'italic'
  | 'backgroundColor'
  | 'backgroundOpacity'
  | 'backgroundRadius'
  | 'backgroundBlur'
  | 'strokeOpacity'
  | 'strokeColor'
  | 'strokeWidth'
  | 'wordHighlight'
  | 'highlightColor'
  | 'highlightBackground'
>
const base: TitleStyle = {
  textOpacity: 100,
  highlightOpacity: 100,
  highlightBackgroundOpacity: 100,
  fontSize: 48,
  color: '#ffffff',
  fontFamily: 'sans-serif',
  fontWeight: 600,
  letterSpacing: 0,
  italic: false,
  backgroundColor: '#000000',
  backgroundOpacity: 0,
  backgroundRadius: 0,
  backgroundBlur: 0,
  strokeOpacity: 100,
  strokeColor: '#000000',
  strokeWidth: 0,
  wordHighlight: false,
  highlightColor: '#161616',
  highlightBackground: '#ffe04a',
}
type Preset = {
  id: string
  category: 'basic' | 'cinema' | 'film' | 'lifestyle'
  style: TitleStyle
}
export const titlePresets: Preset[] = [
  { id: 'default', category: 'basic', style: base },
  {
    id: 'highlight',
    category: 'basic',
    style: { ...base, wordHighlight: true, fontWeight: 800 },
  },
  {
    id: 'slogan',
    category: 'basic',
    style: { ...base, fontSize: 72, fontWeight: 900, italic: true },
  },
  {
    id: 'movie',
    category: 'cinema',
    style: { ...base, fontSize: 80, fontFamily: 'serif', letterSpacing: 12 },
  },
  {
    id: 'classic',
    category: 'cinema',
    style: {
      ...base,
      fontSize: 84,
      fontFamily: 'Kaiti SC',
      letterSpacing: 8,
      color: '#f2d598',
    },
  },
  {
    id: 'chapter',
    category: 'cinema',
    style: { ...base, fontFamily: 'serif', letterSpacing: 5, fontSize: 64 },
  },
  {
    id: 'place',
    category: 'cinema',
    style: {
      ...base,
      fontSize: 36,
      fontWeight: 400,
      letterSpacing: 4,
      backgroundOpacity: 55,
    },
  },
  {
    id: 'note',
    category: 'basic',
    style: { ...base, fontFamily: 'Kaiti SC', italic: true, color: '#ffe37b' },
  },
  {
    id: 'minimal',
    category: 'basic',
    style: { ...base, fontWeight: 300, letterSpacing: 10 },
  },
]

const caption: TitleStyle = {
  ...base,
  fontFamily: 'system-ui',
  strokeWidth: 4,
}
export const subtitlePresets: Preset[] = [
  { id: 'default', category: 'basic', style: caption },
  {
    id: 'ad',
    category: 'lifestyle',
    style: {
      ...caption,
      fontFamily: 'Impact',
      fontWeight: 400,
      strokeWidth: 2,
    },
  },
  {
    id: 'recommend',
    category: 'lifestyle',
    style: { ...caption, fontWeight: 900, strokeWidth: 7 },
  },
  {
    id: 'master',
    category: 'film',
    style: { ...caption, fontWeight: 300, letterSpacing: 3, strokeWidth: 2 },
  },
  {
    id: 'period',
    category: 'film',
    style: {
      ...caption,
      fontFamily: 'Songti SC',
      fontWeight: 300,
      color: '#c8a97e',
      letterSpacing: 4,
    },
  },
  {
    id: 'hand',
    category: 'film',
    style: {
      ...caption,
      fontFamily: 'Kaiti SC',
      fontWeight: 300,
      strokeWidth: 2,
    },
  },
  {
    id: 'history',
    category: 'film',
    style: {
      ...caption,
      fontFamily: 'Kaiti SC',
      fontWeight: 300,
      color: '#c8a97e',
      letterSpacing: 2,
      strokeColor: '#382715',
    },
  },
  {
    id: 'japan',
    category: 'film',
    style: { ...caption, fontFamily: 'Songti SC', strokeWidth: 5 },
  },
  { id: 'simple', category: 'basic', style: { ...base, fontWeight: 500 } },
  {
    id: 'stream',
    category: 'basic',
    style: { ...caption, fontWeight: 400, strokeWidth: 2 },
  },
  {
    id: 'box',
    category: 'basic',
    style: { ...base, fontWeight: 500, backgroundOpacity: 60 },
  },
  {
    id: 'art',
    category: 'film',
    style: {
      ...caption,
      fontFamily: 'serif',
      fontWeight: 300,
      color: '#f2f2f2',
      letterSpacing: 6,
      strokeWidth: 1,
    },
  },
  {
    id: 'hongKong',
    category: 'film',
    style: {
      ...caption,
      fontFamily: 'Songti SC',
      color: '#ffe600',
      fontWeight: 700,
      strokeWidth: 6,
    },
  },
  {
    id: 'suspense',
    category: 'film',
    style: { ...caption, color: '#d9d9d9', fontWeight: 300, letterSpacing: 5 },
  },
  {
    id: 'drama',
    category: 'film',
    style: { ...caption, fontWeight: 800, strokeWidth: 6 },
  },
  {
    id: 'vlog',
    category: 'lifestyle',
    style: { ...caption, fontFamily: 'Kaiti SC', fontWeight: 400 },
  },
]
