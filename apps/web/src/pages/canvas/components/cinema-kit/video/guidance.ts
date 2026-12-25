import { cinemaStyles, videoDirections } from '@/constants/cinema-kit'
import { videoGuidanceMessages as g } from '@/i18n/messages/video-guidance'
import { videoCinemaMessages as m } from '@/i18n/messages/video-cinema'
import type { PromptPart } from '@/pages/canvas/editor/prompt'
import type { CinemaVideo } from '@/pages/canvas/editor/cinema-look'
import { poster, previews, videoPalettes } from './previews'

const paletteNames: Record<string, string> = m.paletteLabels
export const catalog = {
  style: cinemaStyles.map(([name, cover]) => ({
    id: name,
    name,
    cover: '/skill-covers/' + cover + '.webp',
  })),
  palette: videoPalettes.map((p) => ({ ...p, id: p.name, name: paletteNames[p.name] ?? p.name })),
  composition: g.compositions,
  pace: (Object.keys(videoDirections.pace) as NonNullable<CinemaVideo['pace']>[]).map((id) => ({
    id,
    name: g.paces[id],
    file: previews[id],
    cover: poster(previews[id]),
  })),
}
export type Category = keyof typeof catalog
export type Choice = {
  id: string
  name: string
  cover?: string
  file?: string
  colors?: string[]
  text?: string
}

export function compositionFor(text: string) {
  const lines = text.split('\n')
  return g.compositions.find((c) => lines.includes(g.line(c.text)))
}

// Composition is ordinary prompt text. Only replace complete, unedited preset lines.
export function setComposition(parts: PromptPart[], id?: string): PromptPart[] {
  const next = g.compositions.find((c) => c.id === id)
  const result = parts.slice()
  for (const [index, part] of parts.entries()) {
    if (part.type !== 'text') continue
    const current = compositionFor(part.text)
    if (!current) continue
    const lines = part.text.split('\n')
    const i = lines.indexOf(g.line(current.text))
    if (next) lines[i] = g.line(next.text)
    else if (i > 0 && lines[i - 1] === '') lines.splice(i - 1, 2)
    else lines.splice(i, i === 0 && lines[1] === '' ? 2 : 1)
    const text = lines.join('\n')
    if (text) result[index] = { type: 'text', text }
    else result.splice(index, 1)
    return result
  }
  if (next) result.push({ type: 'text', text: (parts.length ? '\n\n' : '') + g.line(next.text) })
  return result
}
