import { describe, expect, it } from 'vitest'
import { builtinModels } from '@tests/fixtures/models'
import {
  agentImageSelection,
  agentMediaPreferences,
  defaultAgentMedia,
  selectedAgentModels,
  agentMediaSelectionChanged,
} from '@/pages/agent/utils/media-selection'

describe('Agent model candidates', () => {
  const models = [
    builtinModels[0],
    builtinModels[1],
    { ...builtinModels[2], canGenerate: true },
    builtinModels[3],
  ]
  it('leaves background to the node even when an older session stored a background preference', () => {
    const model = {
      ...models[0],
      fields: [
        {
          key: 'background',
          label: '图片背景',
          kind: 'choices' as const,
          default: 'opaque',
          options: [
            { value: 'opaque', label: '不透明背景' },
            { value: 'transparent', label: '透明背景' },
          ],
        },
      ],
    }
    const initial = agentImageSelection(model)
    expect(initial.imageParameters).toEqual({})
    const previous = JSON.parse(
      JSON.stringify({ ...initial, imageParameters: { background: 'transparent' } }),
    )
    expect(agentImageSelection(model, previous).imageParameters).toEqual({})
  })
  it('defaults all executable models on and keeps permission mode manual', () => {
    const options = defaultAgentMedia({ permissionMode: 'manual' }, models)
    expect(options.imageModels).toHaveLength(2)
    expect(options.videoModels).toHaveLength(1)
    expect(selectedAgentModels(options, models)).toEqual(
      models.filter((model) => model.canGenerate),
    )
    expect(options.permissionMode).toBe('manual')
  })
  it('submits untouched skill candidates as automatic and preserves each explicit choice', () => {
    const saved = { permissionMode: 'manual' as const }
    const displayed = defaultAgentMedia(saved, models)
    const automatic = agentMediaPreferences(saved, displayed)
    expect(JSON.parse(JSON.stringify(automatic))).toEqual({ ...saved, audioModels: [] })
    const choice = [displayed.imageModels[1]]
    const edited = agentMediaPreferences(saved, displayed, {
      ...displayed,
      imageModels: choice,
      permissionMode: 'automatic',
    })
    expect(edited.imageModels).toEqual(choice)
    expect(edited.videoModels).toBeUndefined()
    const disabled = agentMediaPreferences(edited, displayed, { ...edited, videoModels: [] })
    expect(disabled.videoModels).toEqual([])
    expect(agentMediaPreferences(disabled, defaultAgentMedia(disabled, models))).toEqual(disabled)
  })
  it('honors a single legacy selection instead of expanding it to all candidates', () => {
    const image = agentImageSelection(models[0])
    const saved = { permissionMode: 'manual' as const, image }
    const displayed = defaultAgentMedia(saved, models)
    expect(agentMediaPreferences(saved, displayed).imageModels).toEqual([image])
  })
  it('preserves an explicitly empty list across a persisted round trip and ignores legacy values', () => {
    const options = defaultAgentMedia(
      JSON.parse(
        JSON.stringify({
          permissionMode: 'manual',
          image: { id: models[0].id, revision: models[0].revision },
          imageModels: [],
          videoModels: [],
        }),
      ),
      models,
    )
    expect(selectedAgentModels(options, models)).toEqual([])
    expect(options.image).toBeUndefined()
    expect(options.imageModels).toEqual([])
    expect(options.videoModels).toEqual([])
  })
  it('requires explicit audio selection and preserves its revision', () => {
    const audio = { ...models[0], id: 'audio-model', kind: 'audio' as const }
    const defaults = defaultAgentMedia({ permissionMode: 'manual' }, [...models, audio])
    expect(defaults.audioModels).toEqual([])
    const selected = { ...defaults, audioModels: [{ id: audio.id, revision: audio.revision }] }
    expect(selectedAgentModels(selected, [audio])).toEqual([audio])
    expect(
      agentMediaSelectionChanged({ ...selected, imageModels: [], videoModels: [] }, [audio]),
    ).toBe(false)
  })
  it('blocks stale, removed and disabled choices without silently updating their revision', () => {
    const options = defaultAgentMedia({ permissionMode: 'manual' }, models)
    const revision = options.imageModels[0].revision
    const updated = models.map((model, index) =>
      index === 0 ? { ...model, revision: 'new revision' } : model,
    )
    expect(agentMediaSelectionChanged(options, updated)).toBe(true)
    expect(agentMediaSelectionChanged(options, models.slice(1))).toBe(true)
    expect(
      agentMediaSelectionChanged(
        options,
        models.map((model) => ({ ...model, canGenerate: false })),
      ),
    ).toBe(true)
    expect(options.imageModels[0].revision).toBe(revision)
    expect(selectedAgentModels(options, updated)).toEqual(
      models.slice(1).filter((model) => model.canGenerate),
    )
    expect(agentMediaSelectionChanged(options, models)).toBe(false)
  })
})
