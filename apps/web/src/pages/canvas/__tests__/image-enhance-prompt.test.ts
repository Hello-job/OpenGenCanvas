import { describe, expect, it } from 'vitest'
import { markedImagePrompt } from '@/pages/canvas/editor/image/recipes/catalog'
import { repaintModels } from '@/pages/canvas/editor/image/repaint/settings'
import { builtinModels } from '@tests/fixtures/models'

describe('reference-image enhancement', () => {
  it('sends only the recipe marker and user input', () => {
    expect(markedImagePrompt({ id: 'enhance' }, '  保留皮肤纹理  ')).toBe(
      '[ImageTool:v1:enhance]\n保留皮肤纹理',
    )
  })

  it('offers only published executable models that accept this single source image', () => {
    const model = builtinModels[0]
    expect(
      repaintModels([
        model,
        { ...model, id: 'text-only', maxImages: 0 },
        { ...model, id: 'needs-pair', minImages: 2 },
        { ...model, id: 'needs-video', minVideos: 1 },
        { ...model, id: 'disabled', canGenerate: false },
        { ...model, id: 'unknown', maxImages: undefined },
      ]).map((item) => item.id),
    ).toEqual([model.id])
  })
})
