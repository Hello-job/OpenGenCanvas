import { describe, expect, it } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { imageInput } from '@/pages/canvas/editor/image/generation'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import type { ImageTask } from '@opengencanvas/client/types/image-generation'

const catalog: ModelTemplate[] = (['tts', 'music', 'soundEffect'] as const).map((mode) => ({
  id: crypto.randomUUID(),
  revision: 'audio-v1',
  name: mode,
  kind: 'audio',
  audioMode: mode,
  canGenerate: true,
  minImages: 0,
  maxImages: 0,
  minVideos: 0,
  maxVideos: 0,
  promptLimit: mode === 'tts' ? 4096 : 3000,
  fields: [
    {
      key: 'variant',
      label: '参数',
      kind: 'choices',
      default: mode,
      options: [{ value: mode, label: mode }],
    },
  ],
}))
function fixture() {
  const editor = createCanvasEditor(catalog)
  editor.commands.add('audio', { x: 0, y: 0 })
  return { editor, id: editor.read().nodes[0].id }
}
function task(
  nodeId: string,
  mode: 'tts' | 'music' | 'soundEffect',
): Extract<ImageTask, { kind: 'audio' }> {
  const model = catalog.find((m) => m.audioMode === mode)!
  return {
    kind: 'audio',
    audioMode: mode,
    id: crypto.randomUUID(),
    requestId: crypto.randomUUID(),
    nodeId,
    modelId: model.id,
    modelName: model.name,
    templateRevision: model.revision,
    prompt: '旧输入',
    parameters: { variant: mode },
    inputAssetIds: [],
    status: 'succeeded',
    progress: 100,
    errorCode: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    audioOutputs: [0, 1].map((index) => ({
      id: crypto.randomUUID(),
      index,
      name: `结果${index + 1}`,
      asset: {
        id: crypto.randomUUID(),
        contentType: 'audio/mpeg',
        width: 0,
        height: 0,
        byteSize: 100,
        createdAt: new Date().toISOString(),
        url: '/api/v1/audio-assets/owned',
      },
    })),
  }
}
describe('single audio generation node', () => {
  it('keeps three mode drafts and model parameters through save/restore, with text-only inputs', () => {
    const { editor, id } = fixture()
    for (const mode of ['tts', 'music', 'soundEffect'] as const) {
      editor.commands.setAudioMode(id, mode)
      editor.commands.editPrompt(id, [{ type: 'text', text: mode + ' 内容' }])
      expect(imageInput(editor.read(), catalog, id)).toMatchObject({
        audioMode: mode,
        parameters: { variant: mode },
        inputAssetIds: [],
      })
    }
    editor.commands.setAudioMode(id, 'tts')
    const saved = editor.snapshot(),
      copy = createCanvasEditor(catalog)
    copy.commands.load(saved)
    for (const mode of ['music', 'soundEffect', 'tts'] as const) {
      copy.commands.setAudioMode(id, mode)
      expect(copy.read().nodes[0].data.prompt).toBe(mode + ' 内容')
      expect(copy.read().nodes[0].data.generation?.modelId).toBe(
        catalog.find((m) => m.audioMode === mode)?.id,
      )
    }
    expect(copy.read().nodes).toHaveLength(1)
    editor.commands.setModel(id, catalog[1].id)
    expect(editor.read().nodes[0].data.generation?.modelId).toBe(catalog[0].id)
  })
  it('saves the voice on the single speech draft, restores it after mode switches, and clears it on a different speech model', () => {
    const speech = { ...catalog[0], supportsVoiceLibrary: true }
    const second = { ...speech, id: crypto.randomUUID(), name: '第二个语音模型' }
    const models = [speech, ...catalog.slice(1), second]
    const editor = createCanvasEditor(models)
    editor.commands.setWritable(true)
    editor.commands.add('audio', { x: 0, y: 0 })
    const id = editor.read().nodes[0].id
    editor.commands.setModel(id, speech.id)
    editor.commands.edit(id, '测试语音')
    const voice = { id: crypto.randomUUID() }
    editor.commands.setAudioVoice(id, voice, speech.id)
    expect(imageInput(editor.read(), models, id).voiceId).toBe(voice.id)
    editor.commands.setAudioMode(id, 'music')
    expect(editor.read().nodes[0].data.audio?.voiceId).toBeUndefined()
    const restored = createCanvasEditor(models)
    restored.commands.load(editor.snapshot())
    restored.commands.setWritable(true)
    restored.commands.setAudioMode(id, 'tts')
    expect(restored.read().nodes[0].data.audio?.voiceId).toBe(voice.id)
    expect(restored.read().nodes).toHaveLength(1)
    restored.commands.setModel(id, second.id)
    expect(restored.read().nodes[0].data.audio?.voiceId).toBeUndefined()
    restored.commands.setAudioVoice(id, voice, speech.id)
    expect(restored.read().nodes[0].data.audio?.voiceId).toBeUndefined()
    restored.commands.setWritable(false)
    restored.commands.setAudioVoice(id, voice, second.id)
    expect(restored.read().nodes[0].data.audio?.voiceId).toBeUndefined()
  })
  it('retains newer input/mode and chosen output when results arrive or are polled again', () => {
    const { editor, id } = fixture(),
      t = task(id, 'music')
    t.result = t.audioOutputs![0].asset
    editor.commands.setAudioMode(id, 'music')
    editor.images.acceptTask(id, { ...t, status: 'processing', audioOutputs: undefined })
    editor.commands.setAudioMode(id, 'soundEffect')
    editor.commands.edit(id, '新音效输入')
    editor.images.receiveTasks([t])
    expect(editor.read().nodes[0].data.prompt).toBe('新音效输入')
    expect(editor.read().nodes[0].data.audio?.mode).toBe('soundEffect')
    editor.commands.selectAudioOutput(id, t.id, t.audioOutputs![1].asset.id)
    editor.images.receiveTasks([{ ...t, updatedAt: new Date(Date.now() + 1000).toISOString() }])
    expect(editor.read().nodes[0].data.result?.id).toBe(t.audioOutputs![1].asset.id)
    const saved = editor.snapshot()
    expect(saved.nodes[0].data.outputSelection).toEqual({
      taskId: t.id,
      assetId: t.audioOutputs![1].asset.id,
    })
    expect(JSON.stringify(saved.nodes[0].data)).not.toContain('/api/')
    editor.commands.removeNodes([id])
    editor.images.receiveTasks([t])
    expect(editor.read().nodes).toHaveLength(0)
  })
  it('checks current mode and each model text limit before generating', () => {
    const { editor, id } = fixture()
    editor.commands.edit(id, '字'.repeat(4097))
    expect(() => imageInput(editor.read(), catalog, id)).toThrow('4096')
    editor.commands.setAudioMode(id, 'music')
    editor.commands.edit(id, '字'.repeat(3001))
    expect(() => imageInput(editor.read(), catalog, id)).toThrow('3000')
  })
})
