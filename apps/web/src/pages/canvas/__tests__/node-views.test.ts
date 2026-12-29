import { createElement } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { ReactFlowProvider } from '@xyflow/react'
import { describe, expect, it } from 'vitest'
import { EditorContext } from '@/pages/canvas/components/context'
import { nodeRegistry } from '@/pages/canvas/components/nodes/builtins'
import type { NodeViewProps } from '@/pages/canvas/components/nodes/registry'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import type { ImageAsset, ImageTask } from '@opengencanvas/client/types/image-generation'
import { ImageGenerationContext } from '@/pages/canvas/components/nodes/image/execution-context'
import type { CanvasNode } from '@/pages/canvas/editor/document'

const asset: ImageAsset = {
  id: 'image-asset',
  url: '/api/v1/image-assets/image-asset',
  width: 360,
  height: 640,
  byteSize: 100,
  contentType: 'image/png',
  createdAt: '2026-10-23T00:00:00Z',
}
function fixture(type: 'image' | 'video') {
  const node: CanvasNode = {
    id: type,
    type,
    schemaVersion: 1,
    name: type,
    position: { x: 0, y: 0 },
    data: { text: '', prompt: 'draft', result: asset },
  }
  const definition = nodeRegistry.get(type)
  const props: NodeViewProps = {
    node,
    definition,
    id: node.id,
    data: { nodeId: node.id },
    type,
    selected: false,
    dragging: false,
    draggable: true,
    selectable: true,
    deletable: true,
    isConnectable: true,
    positionAbsoluteX: 0,
    positionAbsoluteY: 0,
    zIndex: 0,
  }
  const editor = createCanvasEditor()
  const render = (content: React.ReactNode) =>
    renderToStaticMarkup(
      createElement(
        EditorContext.Provider,
        { value: editor },
        createElement(
          QueryClientProvider,
          { client: editor.queryClient },
          createElement(ReactFlowProvider, null, content),
        ),
      ),
    )
  return { node, definition, props, render, editor }
}

describe('independent image and video views', () => {
  it('does not expose layout containers as content node types', () => {
    expect(nodeRegistry.list.map((entry) => entry.type)).toEqual([
      'text',
      'image',
      'video',
      'audio',
      'director',
      'script',
    ])
  })
  it('renders image output only in the image component and ignores it for video sizing', () => {
    const image = fixture('image'),
      video = fixture('video')
    expect(image.definition.Component).not.toBe(video.definition.Component)
    expect(image.definition.Editor).not.toBe(video.definition.Editor)
    expect(image.render(createElement(image.definition.Component, image.props))).toContain('<img')
    const videoHtml = video.render(createElement(video.definition.Component, video.props))
    expect(videoHtml).not.toContain('<img')
    expect(videoHtml).not.toContain(asset.url)
    expect(image.definition.size(image.node, [])).toEqual({ width: 270, height: 480 })
    expect(video.definition.size(video.node, [])).toEqual({ width: 480, height: 270 })
  })
  it('provides separate editor semantics and waits for a generation session', () => {
    const image = fixture('image'),
      video = fixture('video')
    const imageHtml = image.render(createElement(image.definition.Editor!, { node: image.node }))
    const videoHtml = video.render(createElement(video.definition.Editor!, { node: video.node }))
    expect(imageHtml).toContain('图片节点编辑器')
    expect(imageHtml).toContain('w-[min(660px,calc(100vw-24px))]')
    expect(imageHtml).toMatch(/<section(?![^>]*style=)/)
    expect(imageHtml).toContain('aria-label="生成"')
    expect(videoHtml).toContain('视频节点编辑器')
    expect(videoHtml).toContain('aria-label="添加引用资源"')
    expect(videoHtml).not.toContain('视频特效库')
    expect(videoHtml).not.toContain('角色库')
    for (const label of [
      '上传',
      '画布参考',
      '标记',
      '预设提示词',
      '更多',
      '选择视频参考模式',
      '优化提示词',
      '翻译',
    ]) {
      expect(videoHtml).toContain(label)
    }
    expect(videoHtml.match(/<button[^>]*aria-label="生成参数"/g)).toHaveLength(1)
    expect(videoHtml).not.toContain('aria-label="调整生成参数"')
    expect(videoHtml).not.toContain('aria-label="视频参考模式"')
    expect(imageHtml).not.toContain('选择视频参考模式')
    expect(videoHtml).toContain('aria-label="收起导演工具箱"')
    expect(imageHtml).toContain('aria-label="展开导演工具箱"')
    for (const name of ['风格', '配色', '构图', '节奏', '相机']) {
      expect(videoHtml).toContain('aria-label="' + name + '"')
    }
    for (const name of ['构图', '节奏']) {
      expect(imageHtml).not.toContain('aria-label="' + name + '"')
    }
    expect(videoHtml).toMatch(/<button[^>]*disabled=""[^>]*aria-label="生成"/)
    expect(videoHtml).not.toContain('暂未接入')
  })

  it.each(['image', 'video'] as const)(
    '%s uses Beui for active tasks and removes it on completion',
    (kind) => {
      const view = fixture(kind)
      // Render the seeded client execution state through the existing SSR view harness.
      view.editor.images.state.getInitialState = view.editor.images.state.getState
      const task: ImageTask = {
        id: 'task',
        nodeId: kind,
        kind,
        requestId: 'request',
        modelId: 'model',
        modelName: 'model',
        templateRevision: '1',
        prompt: 'draft',
        parameters: {},
        inputAssetIds: [],
        status: 'queued',
        progress: 42,
        errorCode: '',
        createdAt: '2026-10-29T00:00:00Z',
        updatedAt: '2026-10-29T00:00:00Z',
      }
      view.editor.images.state.setState({ nodeTasks: { [kind]: task.id } })
      const render = () => view.render(createElement(view.definition.Component, view.props))
      for (const [status, beui, label] of [
        ['queued', 'queued', '排队中'],
        ['submitting', 'queued', '提交中'],
        ['processing', 'generating', '生成中 42%'],
        ['saving', 'refining', '保存素材中'],
      ] as const) {
        view.editor.queryClient.setQueryData(view.editor.images.tasksKey, {
          task: { ...task, status },
        })
        const html = render()
        expect(html).toContain('data-slot="image-generation"')
        expect(html).toContain('data-slot="blue-flow"')
        expect(html).toContain(`data-state="${beui}"`)
        expect(html).toContain('aria-busy="true"')
        expect(html).toContain(`aria-label="${label}"`)
        expect(html).not.toContain('aria-live="polite"')
        expect(html).not.toContain('bg-black/70')
        expect(html).not.toContain('1024 × 1024')
      }
      for (const [status, label] of [
        ['succeeded', ''],
        ['failed', '生成失败'],
        ['uncertain', '结果待确认 · 暂未取得具体原因'],
      ] as const) {
        view.editor.queryClient.setQueryData(view.editor.images.tasksKey, {
          task: { ...task, status },
        })
        const html = render()
        expect(html).not.toContain('data-slot="image-generation"')
        expect(html).toContain(label)
      }
      for (const [errorCode, reason] of [
        ['upstream_request_timeout', '生成请求超时'],
        ['upstream_invalid_response', '生成服务返回的结果格式异常'],
        ['submission_unconfirmed', '未收到可确认的生成响应'],
      ]) {
        view.editor.queryClient.setQueryData(view.editor.images.tasksKey, {
          task: { ...task, status: 'uncertain', errorCode },
        })
        const html = render()
        expect(html).toContain('role="alert"')
        expect(html).toContain(`结果待确认 · ${reason}`)
      }
      view.editor.images.state.setState({
        submissions: {
          [kind]: {
            input: {
              requestId: 'new',
              nodeId: kind,
              modelId: 'model',
              templateRevision: '1',
              prompt: 'draft',
              parameters: {},
              inputAssetIds: [],
            },
            pending: true,
          },
        },
      })
      expect(render()).toContain('data-state="queued"')
      expect(render()).not.toContain('结果待确认')
      view.editor.images.state.setState({ submissions: {} })
      view.editor.queryClient.setQueryData(view.editor.images.tasksKey, {
        task: { ...task, status: 'processing' },
      })
      const disconnected = view.render(
        createElement(
          ImageGenerationContext.Provider,
          {
            value: { error: 'offline', submit: async () => {}, refresh: () => {} },
          },
          createElement(view.definition.Component, view.props),
        ),
      )
      expect(disconnected).toContain('data-slot="image-generation"')
      expect(disconnected).toContain('role="alert"')
      expect(disconnected).toContain('状态更新失败，正在重连')
    },
  )
})
