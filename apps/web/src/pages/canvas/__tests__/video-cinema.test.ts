import { describe, expect, it } from 'vitest'
import { createCanvasEditor } from '../editor/editor'
import { cinemaDirections, isCinemaLook, type CinemaLook } from '../editor/cinema-look'
import { videoPolicy } from '../editor/nodes/video'
import { imagePolicy } from '../editor/nodes/image'
import { imageInput } from '../editor/image/generation'
import { selectModel, type ModelTemplate } from '@opengencanvas/client/lib/models/parameters'

const model: ModelTemplate = {
  id: 'movie',
  revision: 'v1',
  name: 'Movie',
  kind: 'video',
  canGenerate: true,
  fields: [],
}
const look: CinemaLook = {
  video: {
    genre: 'Drama',
    era: '1990s',
    pace: 'Chaotic',
    camera: '35mm Film',
    lens: 'Warm Vintage',
    aperture: 'f/4 Moderate',
    lighting: 'Soft cross',
  },
  palette: { name: 'Black gloss', colors: ['#040302', '#837c75'] },
}
const light = { color: '#aabbcc', brightness: 0, diffusion: 100 } as const

describe('video cinema settings', () => {
  it('retains settings as node data and appends directions once without editing the user prompt', () => {
    const store = createCanvasEditor([model])
    store.commands.add('video', { x: 0, y: 0 })
    const id = store.read().nodes[0].id
    store.commands.edit(id, '两人在车站相遇')
    store.commands.setModel(id, model.id)
    store.commands.setCinemaLook(id, look)
    const node = store.read().nodes[0]
    const saved = videoPolicy.serialize(node)
    const restored = videoPolicy.restore({
      ...node,
      ...saved,
      zIndex: 0,
      size: { width: 480, height: 270 },
    })
    expect(restored.cinemaLook).toEqual(look)
    expect(restored.prompt).toBe('两人在车站相遇')
    expect(videoPolicy.clipboard(saved.data, [model])?.cinemaLook).toEqual(look)
    const input = imageInput({ nodes: [{ ...node, data: restored }], edges: [] }, [model], id)
    expect(input.parameters).toEqual(selectModel(undefined, model).parameters)
    expect(input.prompt).toBe(
      [
        restored.prompt,
        '剧情片，用人物表情和细微动作推进情节。',
        '20 世纪 90 年代的服装、道具与布景。',
        '快速跳切，交替使用长短不一的镜头。',
        '35mm 胶片，细腻颗粒与柔和的高光过渡。',
        '暖调复古镜头，低反差与柔和焦外。',
        'f/4 中等景深，背景轻微虚化。',
        '两侧柔光交叉照明，阴影自然过渡。',
        '配色：Black gloss（#040302、#837c75）',
      ].join('\n\n'),
    )
    store.commands.setCinemaLook(id, undefined)
    expect(imageInput(store.read(), [model], id).prompt).toBe(restored.prompt)
    store.commands.undo()
    expect(store.read().nodes[0].data.cinemaLook).toEqual(look)
    store.commands.duplicate(id)
    expect(store.read().nodes.find((n) => n.id !== id)?.data.cinemaLook).toEqual(look)
    store.commands.setWritable(false)
    store.commands.setCinemaLook(id, undefined)
    expect(store.read().nodes[0].data.cinemaLook).toEqual(look)
  })
  it('supports two ordered custom lights including zero brightness', () => {
    const video = { lights: [light, { ...light, direction: 'back' as const, brightness: 80 }] }
    const data = { text: '', prompt: '', cinemaLook: { video } }
    expect(imagePolicy.clipboard(data, [])).toBeNull()
    expect(cinemaDirections(videoPolicy.clipboard(data, [])?.cinemaLook)).toEqual([
      '灯光 1：#aabbcc，亮度 0%，漫射 100%。',
      '灯光 2：#aabbcc，亮度 80%，漫射 100%。',
    ])
  })
  it('reads legacy lights without sending their position to the video model', () => {
    const store = createCanvasEditor([model])
    store.commands.add('video', { x: 0, y: 0 })
    const id = store.read().nodes[0].id
    const palette = { name: '自定义配色', colors: ['#123456', '#abcdef'], strength: 72 }
    const legacy: CinemaLook = {
      palette,
      video: { lights: [{ ...light, direction: 'left', x: 0, y: 100 }] },
    }
    store.commands.setCinemaLook(id, look)
    store.commands.setCinemaLook(id, legacy)
    const { data } = videoPolicy.serialize(store.read().nodes[0])
    const copy = videoPolicy.clipboard(data, [model])?.cinemaLook
    expect(copy).toEqual(legacy)
    expect(cinemaDirections(copy)).toEqual([
      '灯光 1：#aabbcc，亮度 0%，漫射 100%。',
      '配色：自定义配色（#123456、#abcdef），强度 72%',
    ])
    store.commands.undo()
    expect(store.read().nodes[0].data.cinemaLook).toEqual(look)
    store.commands.redo()
    expect(store.read().nodes[0].data.cinemaLook).toEqual(legacy)
  })
  it('accepts whole video percentages and keeps a disabled palette out of the prompt', () => {
    const palette = { name: '单色', colors: ['#ffeedd'], strength: 0 }
    expect(isCinemaLook({ palette }, 'video')).toBe(true)
    expect(isCinemaLook({ palette }, 'image')).toBe(false)
    expect(cinemaDirections({ palette })).toEqual([])
    expect(isCinemaLook({ palette: { ...palette, strength: 100 } }, 'video')).toBe(true)
    for (const strength of [-1, 2.5, '11', 101, null]) {
      expect(isCinemaLook({ palette: { ...palette, strength } }, 'video')).toBe(false)
    }
  })
  it.each([
    {},
    { camera: 'bad' },
    { genre: 'constructor' },
    { lights: [] },
    { lighting: 'Window', lights: [light] },
    { lights: [light, light, light] },
    { lights: [{ ...light, diffusion: 101 }] },
    { lights: [{ ...light, color: 'red' }] },
    { lights: [{ ...light, direction: 'unknown' }] },
    { lights: [{ ...light, direction: 'left', x: 42 }] },
    { lights: [{ ...light, x: 20, y: 42 }] },
    { lights: [{ ...light, y: 42 }] },
    { lights: [{ ...light, direction: 'left', x: 42, y: 101 }] },
    { lights: [{ ...light, direction: 'left', x: 0.1, y: 65 }] },
  ])('rejects invalid video clipboard settings %j', (video) => {
    expect(videoPolicy.clipboard({ prompt: '', text: '', cinemaLook: { video } }, [])).toBeNull()
  })
})
