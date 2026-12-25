import { describe, it, expect } from 'vitest'
import { catalog, compositionFor, setComposition } from '../components/cinema-kit/video/guidance'
import { cinemaDirections, isCinemaLook } from '../editor/cinema-look'
import type { PromptPart } from '../editor/prompt'

describe('video direction presets', () => {
  it('updates just the composition line and keeps mentions', () => {
    const initial: PromptPart[] = [
      { type: 'reference', nodeId: 'img1' },
      { type: 'text', text: '在雨中奔跑' },
    ]
    const [first, second] = catalog.composition
    const chosen = setComposition(initial, first.id)
    const replaced = setComposition(chosen, second.id)
    expect(replaced.length).toBe(3)
    const part = replaced[2]
    expect(part.type === 'text' && compositionFor(part.text)?.id).toBe(second.id)
    expect(setComposition(replaced)).toEqual(initial)
  })
  it('clears a preset after editing has merged its prompt part with neighboring text', () => {
    const line = '构图：' + catalog.composition[0].text
    const merged: PromptPart[] = [{ type: 'text', text: '奔跑\n\n' + line + '\n\n推镜头' }]
    expect(setComposition(merged)).toEqual([{ type: 'text', text: '奔跑\n\n推镜头' }])
    expect(setComposition([{ type: 'text', text: line }])).toEqual([])
  })
  it('leaves user edits in the prompt', () => {
    const edited: PromptPart[] = [
      { type: 'text', text: '构图：' + catalog.composition[0].text + '手持拍摄。' },
    ]
    expect(setComposition(edited)).toEqual(edited)
    expect(setComposition(edited, 'frame')[0]).toEqual(edited[0])
  })
  it('uses recognized generation fields for pace, style and palette', () => {
    for (const { id } of catalog.pace) {
      const { id: name, colors } = catalog.palette[0]
      const look = { video: { pace: id }, style: catalog.style[0].id, palette: { name, colors } }
      expect(isCinemaLook(look, 'video')).toBe(true)
      expect(cinemaDirections(look)).toHaveLength(3)
    }
  })
})
