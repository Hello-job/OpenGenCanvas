// @vitest-environment jsdom
import { act, useEffect, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { useStore } from 'zustand'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ScriptAssetBatch } from '@/pages/canvas/components/nodes/script/asset-batch'
import { ImageGenerationContext } from '@/pages/canvas/components/nodes/image/execution-context'
import type { ModelControls } from '@/pages/canvas/components/model-controls'
import type { ScriptNodeController } from '@/pages/canvas/hooks/use-script-node'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { selectModel, type GenerationSettings } from '@opengencanvas/client/lib/models/parameters'
import type { ImageTask, ImageTaskInput } from '@opengencanvas/client/types/image-generation'
import { builtinModels } from '@tests/fixtures/models'

vi.mock('@/pages/canvas/components/model-controls', () => ({
  ModelControls: ({
    node,
    disabled,
    onModelChange,
    onParameterChange,
  }: Parameters<typeof ModelControls>[0]) => (
    <div data-settings-node={node.id}>
      <button type="button" disabled={disabled} onClick={() => onModelChange?.('nano-banana-pro')}>
        选择另一个图片模型
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => onParameterChange?.('ratio', '21:9')}
      >
        使用宽图
      </button>
    </div>
  ),
}))

let root: Root
let host: HTMLDivElement
let clear: (() => void) | undefined

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  }))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  clear?.()
  host.remove()
  vi.unstubAllGlobals()
})

function button(label: string) {
  const found = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (item) => item.getAttribute('aria-label') === label || item.textContent?.trim() === label,
  )
  if (!found) throw new Error(`button missing: ${label}`)
  return found
}

function task(nodeId: string, status: ImageTask['status']): ImageTask {
  const model = builtinModels[0]
  return {
    id: crypto.randomUUID(),
    requestId: crypto.randomUUID(),
    nodeId,
    kind: 'image',
    modelId: model.id,
    modelName: model.name,
    templateRevision: model.revision,
    prompt: '旧外套的旅人',
    parameters: selectModel(undefined, model).parameters,
    inputAssetIds: [],
    status,
    progress: status === 'processing' ? 45 : 0,
    errorCode: status === 'failed' ? 'image_provider_failed' : '',
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:01Z',
  }
}

async function fixture(
  statuses: ('idle' | 'failed' | 'running' | 'succeeded' | 'unknown' | 'uncertain' | 'missing')[],
) {
  const editor = createCanvasEditor()
  clear = () => editor.queryClient.clear()
  editor.commands.setCatalog(builtinModels)
  editor.commands.add('script', { x: 0, y: 0 })
  const sourceId = editor.read().nodes[0].id
  const assets = statuses.map((status, index) => {
    editor.commands.add('image', { x: index * 500, y: 300 })
    const image = editor.read().nodes.at(-1)!
    editor.commands.edit(image.id, `形象 ${index + 1}`)
    editor.commands.setModel(image.id, builtinModels[0].id)
    if (['running', 'succeeded', 'failed', 'uncertain'].includes(status))
      editor.images.acceptTask(
        image.id,
        task(image.id, status === 'running' ? 'processing' : (status as ImageTask['status'])),
      )
    if (status === 'unknown') {
      const input: ImageTaskInput = {
        requestId: crypto.randomUUID(),
        nodeId: image.id,
        modelId: builtinModels[0].id,
        templateRevision: builtinModels[0].revision,
        prompt: `原请求 ${index + 1}`,
        parameters: selectModel(undefined, builtinModels[0]).parameters,
        inputAssetIds: [],
      }
      editor.images.setSubmission(image.id, {
        input,
        pending: false,
        retryable: true,
        error: '响应丢失',
      })
    }
    if (status === 'missing')
      editor.images.state.setState((state) => ({
        nodeTasks: { ...state.nodeTasks, [image.id]: crypto.randomUUID() },
      }))
    return {
      id: crypto.randomUUID(),
      kind: 'character' as const,
      name: `旅人 ${index + 1}`,
      description: `形象 ${index + 1}`,
      imageNodeId: image.id,
    }
  })
  const original = editor.read().nodes.find((node) => node.id === sourceId)!.data.script!
  editor.commands.setScript(sourceId, { ...original, assets })
  const submit = vi.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined)
  const refresh = vi.fn<() => void>()
  const onClose = vi.fn<() => void>()
  const output = vi.fn<ScriptNodeController['output']>().mockResolvedValue(undefined)
  const fail = vi.fn<ScriptNodeController['fail']>()
  let controller!: ScriptNodeController
  function Harness() {
    const nodes = useStore(editor.document, (state) => state.nodes)
    const writable = useStore(editor.session, (state) => state.writable)
    const [assetIds, setAssetIds] = useState(assets.map((asset) => asset.id))
    const [settings, setSettings] = useState<GenerationSettings | undefined>(
      selectModel(undefined, builtinModels[0]),
    )
    const [error, setError] = useState('')
    const node = nodes.find((item) => item.id === sourceId)!
    const value = {
      editor,
      node,
      nodes,
      doc: node.data.script!,
      writable,
      locked: !writable,
      busy: false,
      assetIds,
      setAssetIds,
      catalog: builtinModels,
      imageSettings: settings,
      setImageSettings: setSettings,
      settingsFor: () => settings,
      output,
      fail: (cause: unknown) => {
        fail(cause)
        setError(cause instanceof Error ? cause.message : '操作失败')
      },
      error,
      notice: '',
    } as unknown as ScriptNodeController
    useEffect(() => {
      controller = value
    })
    return (
      <ImageGenerationContext.Provider value={{ submit, refresh, error: '' }}>
        <ScriptAssetBatch controller={value} onClose={onClose} />
      </ImageGenerationContext.Provider>
    )
  }
  await act(async () => root.render(<Harness />))
  return { editor, assets, sourceId, submit, refresh, onClose, output, fail, get: () => controller }
}

it('uses live task states and excludes running, completed and unknown admissions from batches', async () => {
  const f = await fixture([
    'idle',
    'failed',
    'running',
    'succeeded',
    'unknown',
    'uncertain',
    'missing',
  ])
  const rows = [...document.querySelectorAll('[data-asset-id]')]
  expect(rows.map((row) => row.getAttribute('data-state'))).toEqual([
    'idle',
    'failed',
    'running',
    'succeeded',
    'unknown',
    'unknown',
    'unknown',
  ])
  expect(f.get().assetIds).toEqual([f.assets[0].id, f.assets[1].id])
  expect(button('选择资产 旅人 1').disabled).toBe(false)
  expect(button('选择资产 旅人 3').disabled).toBe(true)
  expect(button('选择资产 旅人 4').disabled).toBe(true)
  expect(button('选择资产 旅人 5').disabled).toBe(true)
  await act(async () => button('选择全部资产').click())
  expect(f.get().assetIds).toEqual([])
  await act(async () => button('选择全部资产').click())
  expect(f.get().assetIds).toEqual([f.assets[0].id, f.assets[1].id])
  await act(async () => button('创建资产组').click())
  expect(f.output).toHaveBeenCalledExactlyOnceWith('assets', false)
  expect(f.submit).not.toHaveBeenCalled()
  await act(async () => {
    f.editor.images.acceptTask(f.assets[0].imageNodeId, task(f.assets[0].imageNodeId, 'queued'))
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  expect(
    document.querySelector(`[data-asset-id="${f.assets[0].id}"]`)?.getAttribute('data-state'),
  ).toBe('running')
  expect(f.get().assetIds).toEqual([f.assets[1].id])
})

it('retries only the original failed node and recovers an unknown POST without changing its input', async () => {
  const f = await fixture(['failed', 'unknown', 'uncertain'])
  const original = structuredClone(f.editor.images.read().submissions[f.assets[1].imageNodeId])
  await act(async () => button('重试资产 旅人 1').click())
  expect(f.submit).toHaveBeenLastCalledWith(f.assets[0].imageNodeId)
  await act(async () => button('核对资产 旅人 2 原请求').click())
  expect(f.submit).toHaveBeenLastCalledWith(f.assets[1].imageNodeId)
  expect(f.editor.images.read().submissions[f.assets[1].imageNodeId]).toEqual(original)
  expect(f.submit).toHaveBeenCalledTimes(2)
  await act(async () => button('核对资产 旅人 3 原请求').click())
  expect(f.refresh).toHaveBeenCalledExactlyOnceWith()
  expect(f.submit).toHaveBeenCalledTimes(2)
})

it('edits detached settings without writing generation fields to the script or existing images', async () => {
  const f = await fixture(['idle'])
  const before = structuredClone(f.editor.read().nodes)
  const detached = document
    .querySelector('[data-settings-node]')
    ?.getAttribute('data-settings-node')
  expect(detached).not.toBe(f.sourceId)
  await act(async () => button('选择另一个图片模型').click())
  await act(async () => button('使用宽图').click())
  expect(f.get().imageSettings?.modelId).toBe('nano-banana-pro')
  expect(f.get().imageSettings?.parameters.ratio).toBe('21:9')
  expect(f.editor.read().nodes).toEqual(before)
  await act(async () => button('生成选中').click())
  expect(f.output).toHaveBeenCalledExactlyOnceWith('assets', true)
})

it('blocks duplicate batch actions and dismissal only while the action is in flight', async () => {
  const f = await fixture(['idle'])
  let release!: () => void
  f.output.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        release = resolve
      }),
  )
  await act(async () => button('生成选中').click())
  expect(button('关闭资产批量生成').disabled).toBe(true)
  await act(async () => {
    button('生成选中').click()
    button('创建资产组').click()
    button('关闭资产批量生成').click()
  })
  expect(f.output).toHaveBeenCalledTimes(1)
  expect(f.onClose).not.toHaveBeenCalled()
  await act(async () => release())
  await act(async () => button('关闭资产批量生成').click())
  expect(f.onClose).toHaveBeenCalledExactlyOnceWith()
})

it('retains read-only viewing and closing while denying selections, settings and retries', async () => {
  const f = await fixture(['idle', 'failed', 'unknown'])
  await act(async () => f.editor.commands.setWritable(false))
  for (const label of [
    '选择资产 旅人 1',
    '重试资产 旅人 2',
    '核对资产 旅人 3 原请求',
    '选择另一个图片模型',
    '生成选中',
    '创建资产组',
  ])
    expect(button(label).disabled).toBe(true)
  expect(button('关闭资产批量生成').disabled).toBe(false)
  await act(async () => button('关闭资产批量生成').click())
  expect(f.onClose).toHaveBeenCalledExactlyOnceWith()
  expect(f.submit).not.toHaveBeenCalled()
  expect(f.output).not.toHaveBeenCalled()
})

it('shows a rejected save without claiming success or locking the dialog closed', async () => {
  const f = await fixture(['idle'])
  const before = structuredClone(f.editor.read().nodes)
  f.output.mockRejectedValueOnce(new Error('画布保存失败，草稿已保留'))
  await act(async () => button('创建资产组').click())
  expect(document.querySelector('[role="alert"]')?.textContent).toBe('画布保存失败，草稿已保留')
  expect(f.fail).toHaveBeenCalledOnce()
  expect(f.editor.read().nodes).toEqual(before)
  expect(f.submit).not.toHaveBeenCalled()
  expect(f.onClose).not.toHaveBeenCalled()
  expect(button('关闭资产批量生成').disabled).toBe(false)
})
