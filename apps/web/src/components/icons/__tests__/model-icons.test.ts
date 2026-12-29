import { readFileSync, existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { modelIconSource } from '@opengencanvas/client/lib/models/icons'

describe('model icon mapping', () => {
  it('covers the shipped LLM, image, video and audio catalogues with local assets', () => {
    const missing: string[] = []
    for (const file of [
      'chat_presets',
      'catalog',
      'apimart_catalog',
      'audio_catalog',
      'metaso_catalog',
    ]) {
      const entries = JSON.parse(
        readFileSync(
          new URL(`../../../../../server/internal/models/${file}.json`, import.meta.url),
          'utf8',
        ),
      ) as { name: string }[]
      for (const model of entries) {
        const source = modelIconSource(model)
        if (
          !source ||
          !existsSync(new URL(`../../../../../../packages/ui/public${source}`, import.meta.url))
        )
          missing.push(model.name)
      }
    }
    expect(missing).toEqual([])
  })

  it('keeps reviewed family identity when a display name is changed', () => {
    expect(modelIconSource({ icon: 'seedream', name: 'GPT production' })).toBe(
      '/model-icons/seed.png',
    )
    expect(modelIconSource({ icon: 'seedance' })).toBe('/model-icons/seed.png')
    expect(modelIconSource({ icon: 'image', name: 'Qwen Image 3.0' })).toBe('/model-icons/qwen.png')
    expect(modelIconSource({ name: 'deepseek-v4.1-flash' })).toBe('/model-icons/deepseek.svg')
    expect(modelIconSource({ name: '通义万相' })).toBe('/model-icons/wan.png')
    expect(modelIconSource({ icon: 'nano-banana', name: 'Custom model' })).toBe(
      '/model-icons/nanobanana.svg',
    )
    expect(modelIconSource({ icon: 'gemini', kind: 'image', name: 'Nano Banana 2 官方版' })).toBe(
      '/model-icons/nanobanana.svg',
    )
    expect(modelIconSource({ upstreamModel: 'gemini-3.1-flash-image-preview-official' })).toBe(
      '/model-icons/nanobanana.svg',
    )
    expect(modelIconSource({ upstreamModel: 'MiniMax-Hailuo-2.3', name: 'Video' })).toBe(
      '/model-icons/hailuo.png',
    )
  })

  it('never converts an unknown name or icon key into a remote asset path', () => {
    expect(
      modelIconSource({ name: 'Custom LLM', icon: 'https://example.test/icon.svg' }),
    ).toBeUndefined()
    expect(modelIconSource({ name: 'Options Model 134' })).toBeUndefined()
  })
})
