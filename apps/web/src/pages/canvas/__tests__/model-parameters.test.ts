import { builtinModels } from '@tests/fixtures/models'
import { describe, expect, it } from 'vitest'
import {
  getModel as lookupModel,
  modelIssues,
  supportsVariant,
  selectableFields,
  modelBudgetLabel,
  modelChoices,
  imageSizeOptions,
  parameterLabel,
  parameterSummary,
  selectModel,
  previewSize,
  type ModelTemplate,
} from '@opengencanvas/client/lib/models/parameters'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { parseClipboardNode } from '@/pages/canvas/editor/clipboard'
import { serializeCanvas } from '@/pages/canvas/editor/persistence'
import { canvasEstimateRequest, imageInput } from '@/pages/canvas/editor/image/generation'

describe('model capability state', () => {
  it('checks complete published combinations without rewriting stale drafts', () => {
    const model: ModelTemplate = {
      ...builtinModels[0],
      rules: [],
      fields: ['size', 'ratio'].map((key) => ({
        key,
        label: key,
        kind: 'choices',
        default: 'a',
        options: ['a', 'b'].map((value) => ({ value, label: value })),
      })),
      variants: ['a', 'b'].map((value, images) => ({
        images,
        videos: 0,
        fields: { size: { allowed: [value] }, ratio: { allowed: [value] } },
      })),
    }
    const draft = { ...selectModel(undefined, model), parameters: { size: 'a', ratio: 'b' } }
    expect(modelIssues(model, draft)).toContain('combination')
    expect(selectModel(draft, model).parameters).toEqual({ size: 'a', ratio: 'a' })
    expect(draft.parameters.ratio).toBe('b')
    expect(selectableFields(model, draft.parameters)).toMatchObject([
      { options: [{ value: 'a' }, { value: 'b' }] },
      { options: [{ value: 'a' }] },
    ])
    expect(supportsVariant(model, { size: 'b', ratio: 'b' }, 0, 0)).toBe(false)
    expect(supportsVariant(model, { size: 'b', ratio: 'b' }, 1, 0)).toBe(true)
  })
  it('binds complete single media drafts and keeps batch and voice-library estimates read-only', () => {
    const input = {
      nodeId: 'node',
      modelId: 'video',
      templateRevision: 'rev',
      prompt: '运动',
      parameters: { duration: 4 },
      inputAssetIds: ['image'],
      inputVideoAssetIds: ['clip'],
    }
    const estimate = canvasEstimateRequest('scope', input, true)
    expect(estimate).toMatchObject({
      bindQuote: true,
      referenceCount: 1,
      input: {
        scopeId: 'scope',
        inputAssetIds: ['image'],
        inputVideoAssetIds: ['clip'],
        parameters: { duration: 4 },
      },
    })
    expect(canvasEstimateRequest('scope', input, false).bindQuote).toBeUndefined()
    const audio = {
      ...input,
      modelId: 'speech',
      audioMode: 'tts' as const,
      inputAssetIds: [],
      inputVideoAssetIds: [],
      parameters: {},
    }
    expect(canvasEstimateRequest('scope', audio, true).bindQuote).toBe(true)
    expect(
      canvasEstimateRequest('scope', { ...audio, voiceId: 'voice' }, true).bindQuote,
    ).toBeUndefined()
    expect(canvasEstimateRequest('scope', { ...input, prompt: '' }, true).bindQuote).toBeUndefined()
  })
  it('keeps model names free of routing, prices, tags and success rates', () => {
    const direct: ModelTemplate = {
      ...builtinModels[0],
      name: 'GPT Image 2.6 Sunburst',
      selection: 'channel',
      channelLabel: 'GPT官方渠道',
      tags: ['推荐'],
      availability: { successRate24h: 1, days: [] },
      priceTiers: [{ unit: 'expression', reserve: '153000000' }],
    }
    const automatic: ModelTemplate = { ...direct, selection: 'logical', channelLabel: undefined }
    for (const item of [direct, automatic]) {
      const { options, selectedLabel } = modelChoices([item], item)
      expect(options).toEqual([{ item, label: item.name }])
      expect(selectedLabel).toBe(item.name)
    }
    expect(modelChoices([], direct).selectedLabel).toBe(direct.name)
    expect(modelChoices([]).selectedLabel).toBe('')
  })

  it('labels published image sizes by aspect ratio and keeps the selected pixel value', () => {
    const model: ModelTemplate = {
      ...builtinModels[0],
      fields: [
        {
          key: 'size',
          label: '尺寸',
          kind: 'choices',
          default: '1152x2048',
          options: [
            {
              value: '1152x2048',
              label: '1152 × 2048',
              imageSize: { ratio: '9:16', resolution: '2K' },
            },
            {
              value: '2160x3840',
              label: '2160 × 3840',
              imageSize: { ratio: '9:16', resolution: '4K' },
            },
            { value: 'auto', label: '自动' },
          ],
        },
      ],
    }
    const settings = selectModel(undefined, model)
    expect(settings.parameters.size).toBe('1152x2048')
    expect(previewSize(settings, [model])).toEqual({ width: 270, height: 480 })
    expect(parameterSummary(model, settings)).toBe('9:16 · 2K')
    expect(parameterLabel(model.fields[0]!, '2160x3840')).toBe('9:16 · 4K')
    expect(parameterLabel(model.fields[0]!, 'auto')).toBe('自动')
    expect(imageSizeOptions(model.fields[0]!)).toEqual([
      { value: '1152x2048', ratio: '9:16', resolution: '2K' },
      { value: '2160x3840', ratio: '9:16', resolution: '4K' },
      { value: 'auto', ratio: '自动', resolution: '自动' },
    ])
  })

  it('sizes pending image nodes from the requested pixels while keeping the output authoritative', () => {
    const model: ModelTemplate = {
      ...builtinModels[0],
      fields: [
        {
          key: 'size',
          label: '尺寸',
          kind: 'choices',
          default: '1024x1024',
          options: [
            { value: '1024x1024', label: '1:1', imageSize: { ratio: '1:1', resolution: '1K' } },
            { value: '1024x768', label: '4:3', imageSize: { ratio: '4:3', resolution: '1K' } },
            { value: 'auto', label: '自动' },
          ],
        },
      ],
    }
    const store = createCanvasEditor([model])
    store.commands.add('image', { x: 0, y: 0 })
    const id = store.read().selectedId!
    store.commands.edit(id, '角色设定')
    expect(store.snapshot().nodes[0].size).toEqual({ width: 480, height: 480 })
    store.commands.setParameter(id, 'size', '1024x768')
    expect(store.snapshot().nodes[0].size).toEqual({ width: 480, height: 360 })
    expect(imageInput(store.read(), [model], id).parameters.size).toBe('1024x768')
    const settings = store.read().nodes[0].data.generation!
    expect(previewSize(settings, [model], { width: 900, height: 1200 })).toEqual({
      width: 360,
      height: 480,
    })
    for (const size of ['auto', '123x456']) {
      expect(previewSize({ ...settings, parameters: { size } }, [model])).toEqual({
        width: 480,
        height: 270,
      })
    }
  })

  it('selects the first published model of each node kind with its parameter defaults', () => {
    const store = createCanvasEditor(builtinModels)
    for (const type of ['image', 'video', 'text', 'audio'] as const) {
      store.commands.add(type, { x: 0, y: 0 })
      const node = store.read().nodes.at(-1)!
      const model = builtinModels.find((item) => item.kind === type)
      expect(node.data.generation).toEqual(model ? selectModel(undefined, model) : undefined)
    }
    store.commands.edit(store.read().nodes[0].id, 'A mountain at sunset')
    expect(imageInput(store.read(), builtinModels, store.read().nodes[0].id)).toMatchObject({
      modelId: builtinModels[0].id,
      parameters: { resolution: '2K', ratio: '16:9' },
    })
    const restored = createCanvasEditor([...builtinModels].reverse())
    restored.commands.load(serializeCanvas(store.read()))
    restored.commands.initializeModels()
    expect(restored.read().nodes.map((node) => node.data.generation)).toEqual(
      store.read().nodes.map((node) => node.data.generation),
    )
  })
  it('undoes a new node and its default model together', () => {
    const store = createCanvasEditor(builtinModels)
    store.commands.add('image', { x: 0, y: 0 })
    const settings = store.read().nodes[0].data.generation
    store.commands.undo()
    expect(store.read().nodes).toEqual([])
    store.commands.redo()
    expect(store.read().nodes[0].data.generation).toEqual(settings)
  })
  it('initializes missing selections after catalog loading without changing existing choices', () => {
    const store = createCanvasEditor()
    store.commands.add('image', { x: 0, y: 0 })
    store.commands.add('video', { x: 600, y: 0 })
    store.commands.edit(store.read().nodes[0].id, 'Keep this prompt')
    store.commands.initializeModels()
    expect(store.read().nodes.every((node) => !node.data.generation)).toBe(true)
    store.commands.setCatalog(builtinModels)
    store.commands.initializeModels()
    expect(store.read().nodes[0].data.prompt).toBe('Keep this prompt')
    expect(store.read().nodes[0].data.generation?.modelId).toBe(builtinModels[0].id)
    expect(store.read().nodes[1].data.generation?.modelId).toBe(builtinModels[2].id)
    store.commands.setModel(store.read().nodes[0].id, builtinModels[1].id)
    store.commands.setParameter(store.read().nodes[0].id, 'ratio', '4:5')
    const before = store.read().nodes
    store.commands.setCatalog([builtinModels[0]])
    store.commands.initializeModels()
    expect(store.read().nodes).toBe(before)
  })
  it('does not initialize read-only nodes or use a failed catalog response', () => {
    const store = createCanvasEditor()
    store.commands.add('image', { x: 0, y: 0 })
    const before = store.read().nodes
    store.commands.setCatalog(builtinModels)
    store.commands.setWritable(false)
    store.commands.initializeModels()
    expect(store.read().nodes).toBe(before)
    store.commands.setWritable(true)
    store.queryClient
      .getQueryCache()
      .find({ queryKey: store.modelsKey })!
      .setState({
        status: 'error',
        error: new Error('Catalog unavailable'),
      })
    store.commands.initializeModels()
    expect(store.read().nodes).toBe(before)
    store.commands.setCatalog(builtinModels)
    store.commands.initializeModels()
    expect(store.read().nodes[0].data.generation?.modelId).toBe(builtinModels[0].id)
  })
  it('requires an explicit model selection to acknowledge a changed parameter revision', () => {
    const store = createCanvasEditor(builtinModels)
    store.commands.add('image', { x: 0, y: 0 })
    const id = store.read().selectedId!
    store.commands.setModel(id, 'seedream-4.5')
    const changed = { ...getModel('seedream-4.5')!, revision: 'admin-override-v2' }
    store.commands.setCatalog([changed])
    expect(modelIssues(changed, store.read().nodes[0].data.generation!)).toContain('revision')
    store.commands.setModel(id, changed.id)
    expect(store.read().nodes[0].data.generation!.templateRevision).toBe(changed.revision)
  })
  it('starts without models and never falls back to built-ins after a publication is withdrawn', () => {
    const store = createCanvasEditor()
    store.commands.add('image', { x: 0, y: 0 })
    const id = store.read().selectedId!
    store.commands.setModel(id, 'seedream-4.5')
    expect(store.read().nodes[0].data.generation).toBeUndefined()
    store.commands.setCatalog(builtinModels)
    store.commands.setModel(id, 'seedream-4.5')
    const settings = store.read().nodes[0].data.generation
    store.commands.setCatalog([], '模型列表加载失败')
    store.commands.setParameter(id, 'resolution', '4K')
    expect(store.read().catalog).toEqual([])
    expect(store.read().nodes[0].data.generation).toEqual(settings)
  })
  it('uses valid defaults and distinct image/video parameter fields', () => {
    for (const model of builtinModels)
      expect(modelIssues(model, selectModel(undefined, model))).toEqual([])
    expect(getModel('seedream-4.5')!.fields.some((f) => f.key === 'duration')).toBe(false)
    expect(getModel('kling-3.0')!.fields.some((f) => f.key === 'resolution')).toBe(false)
  })
  it('replaces unsupported shared values with defaults and restores compatible model drafts', () => {
    const nano = getModel('nano-banana-pro')!,
      seedream = getModel('seedream-4.5')!
    const previous = selectModel(undefined, nano)
    previous.parameters.ratio = '4:5'
    const next = selectModel(previous, seedream)
    expect(next.parameters).toEqual({ resolution: '2K', ratio: '16:9' })
    expect(modelIssues(seedream, next)).toEqual([])
    next.parameters.resolution = '4K'
    const back = selectModel(next, nano)
    expect(back.parameters).toEqual(previous.parameters)
  })
  it('keeps supported values and replaces ranges outside bounds or off the new step', () => {
    const source = getModel('seedance-1.5-pro')!
    const nextModel: ModelTemplate = {
      ...source,
      id: 'stepped-video',
      fields: source.fields.map((field) =>
        field.key === 'duration' && field.kind === 'range'
          ? { ...field, min: 4, max: 10, step: 2, default: 6 }
          : field,
      ),
    }
    for (const duration of [5, 12]) {
      const previous = selectModel(undefined, source)
      previous.parameters = { ...previous.parameters, ratio: '9:16', duration, audio: false }
      const next = selectModel(previous, nextModel)
      expect(next.parameters).toEqual({ ...previous.parameters, duration: 6 })
      expect(modelIssues(nextModel, next)).toEqual([])
      expect(previous.parameters.duration).toBe(duration)
    }
  })
  it('revalidates stored drafts against the current model fields', () => {
    const source = selectModel(undefined, getModel('seedance-1.5-pro')!)
    source.drafts['kling-3.0'] = { duration: 99, ratio: '4:3', quality: 'retired', audio: false }
    const next = selectModel(source, getModel('kling-3.0')!)
    expect(next.parameters).toEqual({
      duration: 5,
      ratio: '16:9',
      quality: 'standard',
      audio: false,
    })
    expect(modelIssues(getModel('kling-3.0')!, next)).toEqual([])
  })
  it('commits corrected settings with the model switch, supports undo, and respects read-only state', () => {
    const store = createCanvasEditor(builtinModels)
    store.commands.add('image', { x: 0, y: 0 })
    const id = store.read().selectedId!
    store.commands.setModel(id, 'nano-banana-pro')
    store.commands.setParameter(id, 'ratio', '4:5')
    const before = store.read().nodes[0].data.generation
    store.commands.setWritable(false)
    store.commands.setModel(id, 'seedream-4.5')
    expect(store.read().nodes[0].data.generation).toBe(before)
    store.commands.setWritable(true)
    store.commands.setModel(id, 'seedream-4.5')
    const corrected = store.read().nodes[0].data.generation!
    expect(corrected.parameters).toEqual({ resolution: '2K', ratio: '16:9' })
    const restored = createCanvasEditor(builtinModels)
    restored.commands.load(serializeCanvas(store.read()))
    expect(restored.read().nodes[0].data.generation).toEqual(corrected)
    store.commands.undo()
    expect(store.read().nodes[0].data.generation).toEqual(before)
    store.commands.redo()
    expect(store.read().nodes[0].data.generation).toEqual(corrected)
  })
  it('resolves intersecting and chained combination rules when switching models', () => {
    const previous = selectModel(undefined, getModel('seedance-1.5-pro')!)
    previous.parameters = {
      ...previous.parameters,
      ratio: '9:16',
      resolution: '1080P',
      duration: 10,
    }
    const model: ModelTemplate = {
      ...getModel('seedance-1.5-pro')!,
      id: 'constrained-video',
      rules: [
        { when: { ratio: '9:16' }, allowed: { resolution: ['480P', '1080P'] } },
        { when: { ratio: '9:16' }, allowed: { resolution: ['480P', '720P'] } },
        { when: { resolution: '480P' }, allowed: { duration: [4, 6] } },
      ],
    }
    const next = selectModel(previous, model)
    expect(next.parameters).toEqual({ ...previous.parameters, resolution: '480P', duration: 4 })
    expect(modelIssues(model, next)).toEqual([])
  })
  it('uses validated defaults if inherited combination rules conflict or cycle', () => {
    const previous = selectModel(undefined, getModel('seedance-1.5-pro')!)
    previous.parameters = { ...previous.parameters, ratio: '9:16', duration: 10 }
    const model: ModelTemplate = {
      ...getModel('seedance-1.5-pro')!,
      id: 'cyclic-video',
      rules: [
        { when: { ratio: '9:16', duration: 10 }, allowed: { duration: [6] } },
        { when: { ratio: '9:16', duration: 6 }, allowed: { duration: [10] } },
      ],
    }
    expect(selectModel(previous, model).parameters).toEqual(
      selectModel(undefined, model).parameters,
    )
    model.rules = [
      { when: { ratio: '9:16' }, allowed: { duration: [4] } },
      { when: { ratio: '9:16' }, allowed: { duration: [6] } },
    ]
    expect(selectModel(previous, model).parameters).toEqual(
      selectModel(undefined, model).parameters,
    )
  })
  it('preserves prompts, isolates copies, validates writes and supports undo', () => {
    const store = createCanvasEditor(builtinModels)
    store.commands.add('video', { x: 0, y: 0 })
    const id = store.read().selectedId!
    store.commands.edit(id, 'camera motion')
    const settings = store.read().nodes[0].data.generation
    store.commands.setModel(id, 'seedream-4.5')
    expect(store.read().nodes[0].data.generation).toBe(settings)
    store.commands.setModel(id, 'kling-3.0')
    store.commands.setParameter(id, 'duration', 15)
    store.commands.setParameter(id, 'duration', 16)
    expect(store.read().nodes[0].data.generation!.parameters.duration).toBe(15)
    store.commands.setModel(id, 'seedance-1.5-pro')
    const node = store.read().nodes[0]
    expect(node.data.prompt).toBe('camera motion')
    expect(node.data.generation!.parameters.duration).toBe(5)
    expect(modelIssues(getModel('seedance-1.5-pro')!, node.data.generation!)).toEqual([])
    store.commands.undo()
    expect(store.read().nodes[0].data.generation!.modelId).toBe('kling-3.0')
    store.commands.duplicate(id)
    const copyId = store.read().selectedId!
    store.commands.setParameter(copyId, 'duration', 5)
    expect(store.read().nodes[0].data.generation!.parameters.duration).toBe(15)
  })
  it('copies only capability fields from the clipboard and rejects malformed settings', () => {
    const node = {
      type: 'image',
      name: 'Image',
      data: { text: '', prompt: '', generation: selectModel(undefined, getModel('seedream-4.5')!) },
    }
    node.data.generation.parameters.secret = 'untrusted'
    const parsed = parseClipboardNode(
      JSON.stringify({ format: 'opengencanvas-node-v1', node }),
      builtinModels,
    )!
    expect(parsed.data.generation?.parameters.secret).toBeUndefined()
    expect(parsed.data.generation?.parameters.resolution).toBe('2K')
    const invalid = structuredClone(node)
    invalid.data.generation.modelId = 'not-published'
    expect(
      parseClipboardNode(
        JSON.stringify({ format: 'opengencanvas-node-v1', node: invalid }),
        builtinModels,
      ),
    ).toBeNull()
  })
  it('bounds portrait preview dimensions without changing requested output resolution', () => {
    const settings = selectModel(undefined, getModel('seedream-4.5')!)
    settings.parameters.ratio = '9:16'
    expect(previewSize(settings, builtinModels)).toEqual({ width: 270, height: 480 })
    expect(settings.parameters.resolution).toBe('2K')
  })
})

function getModel(id: string) {
  return lookupModel(id, builtinModels)
}

describe('retail model choices', () => {
  it('keeps ranges, extras, tokens and receipt caps in the budget details', () => {
    const model: ModelTemplate = {
      ...builtinModels[0],
      name: 'A',
      selection: 'logical',
      priceTiers: [
        { unit: 'request', amount: '1000001', extras: true },
        { unit: 'request', amount: '2000000' },
      ],
    }
    expect(modelBudgetLabel(model)).toBe('A · 自动 · 1.000001–2 积分/次 + 附加项')
    model.priceTiers = [
      {
        unit: 'request',
        amount: '1000000',
        extras: true,
        items: [
          { meter: 'request', amount: '2000000' },
          { meter: 'second', amount: '500000' },
        ],
      },
    ]
    expect(modelBudgetLabel(model)).toContain('附加项 2 积分/次、0.5 积分/秒')
    model.priceTiers = [{ unit: 'request', reserve: '5000000' }]
    expect(modelBudgetLabel(model)).toBe('A · 自动 · 预占 5 积分')
    model.priceTiers = [
      { unit: 'token', input: '1000000', output: '2000000', cached: '100000', shadow: true },
    ]
    expect(modelBudgetLabel(model)).toContain('试算 输入 1 / 输出 2 / 缓存 0.1 积分/百万 Token')
  })
})

it('numbers duplicate names without reordering or merging selectable IDs', () => {
  const model = { name: '绘图', gatewayModelId: 'family', channelLabel: '官方' }
  const items = [
    { ...model, id: 'a' },
    { ...model, id: 'b', name: '绘图 Pro', gatewayModelId: undefined },
    { ...model, id: 'c', channelLabel: '经济' },
    { id: 'd', name: model.name, selection: 'logical' },
  ]
  const { options, selectedLabel } = modelChoices(items, items[3])
  expect(options.map(({ item, label }) => [item.id, label])).toEqual([
    ['a', '绘图 · 01'],
    ['b', '绘图 Pro'],
    ['c', '绘图 · 02'],
    ['d', '绘图 · 03'],
  ])
  expect(selectedLabel).toBe('绘图 · 03')
  expect(options[3].item).toBe(items[3])
})
