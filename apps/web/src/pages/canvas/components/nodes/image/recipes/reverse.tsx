import { ModelSelectItem } from '@opengencanvas/ui/components/platform/tool-model-picker'
import { modelChoices } from '@opengencanvas/client/lib/models/parameters'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useState, useRef, useContext, useEffectEvent, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useStore } from 'zustand'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { useCanvasEditor, PersistenceContext } from '@/pages/canvas/components/context'
import {
  useToolWorkspace,
  type ToolWorkspaceProps,
} from '@/pages/canvas/components/tools/workspace-context'
import { getAgentRequest, getVisionModelCatalog, submitAgentRun, publicText } from '@/pages/agent'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { imageResultPosition } from '@/pages/canvas/editor/image/result-position'
import { X } from 'lucide-react'
import { NodeToolbar, Position, useReactFlow } from '@xyflow/react'
import { useImageWorkspaceFit } from '@/pages/canvas/hooks/use-image-workspace-fit'
import { InlineImageTool } from '@/pages/canvas/components/tools/inline-image-tool'
import { Select, SelectTrigger, SelectContent } from '@opengencanvas/ui/components/ui/beui/select'
const marker = '[ImageTool:v1:reverse-prompt]\n'
export default function ReverseWorkspace({ nodeId, onClose, onBusyChange }: ToolWorkspaceProps) {
  const panel = useRef<HTMLElement>(null)
  const autoPrepared = useRef(false)
  const flow = useReactFlow()
  const openWorkspace = useToolWorkspace()
  useImageWorkspaceFit(nodeId, panel)
  const editor = useCanvasEditor(),
    save = useContext(PersistenceContext)
  const personal = useStore(editor.session, (s) => !s.scopeId?.startsWith('team:'))
  const cache = useQueryClient()
  const models = useQuery({
    queryKey: ['image-analysis-models'],
    queryFn: getVisionModelCatalog,
    enabled: personal,
  })
  const [selected, setSelected] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const contextId = save?.controller.canvasId,
    prepared = useRef<string>(undefined),
    [draftId, setDraftId] = useState<string>()
  const node = useStore(editor.document, (s) => s.nodes.find((n) => n.id === nodeId))
  const result = useStore(editor.document, (s) =>
    s.nodes.find((n) => n.id === (node?.data.imageAnalysis ? nodeId : draftId)),
  )
  const analysis = result?.data.imageAnalysis
  const enabled = models.data?.models.filter((m) => m.supportsImages) ?? [],
    model = enabled.find((m) => m.id === (selected || analysis?.modelId)) ?? enabled[0]
  const { options, selectedLabel } = modelChoices(enabled, model)
  const run = useQuery({
    queryKey: ['image-analysis-run', analysis?.requestId, contextId],
    enabled: !!analysis && !!contextId,
    retry: false,
    queryFn: async () => {
      try {
        return await getAgentRequest(analysis!.requestId, contextId)
      } catch (e) {
        if (e instanceof APIError && e.status === 404) return null
        throw e
      }
    },
    refetchInterval: (q) =>
      q.state.data && ['queued', 'running', 'stopping'].includes(q.state.data.run.status)
        ? 1200
        : false,
  })
  const answer = run.data?.messages
    .filter((m) => m.role === 'assistant')
    .map((m) => publicText(m.content))
    .join('\n')
    .trim()
  async function prepareOrSubmit(prepareOnly: boolean) {
    if (!save || !personal || !contextId || busy || !node) return
    setBusy(true)
    onBusyChange?.(true)
    setError('')
    try {
      await save.controller.beforeOperation()
      const state = editor.read(),
        source = state.nodes.find((n) => n.id === (analysis?.sourceNodeId ?? nodeId))
      if (
        source?.type !== 'image' ||
        !source.data.result ||
        (analysis && analysis.sourceAssetId !== source.data.result.id)
      )
        throw new Error('原图已改变或删除')
      let target = analysis ? result : state.nodes.find((n) => n.id === prepared.current)
      if (!target) {
        target = {
          id: crypto.randomUUID(),
          type: 'text',
          schemaVersion: 1,
          name: '反推提示词',
          position: { x: 0, y: 0 },
          data: {
            text: '',
            prompt: '',
            imageAnalysis: {
              sourceNodeId: source.id,
              sourceAssetId: source.data.result.id,
              requestId: crypto.randomUUID(),
              ...(model ? { modelId: model.id, modelRevision: model.revision } : {}),
            },
          },
        }
        target.position = imageResultPosition(source, target, state.nodes, state.catalog)
        prepared.current = target.id
        editor.commands.insertGraph(
          {
            nodes: [target],
            edges: [
              {
                id: crypto.randomUUID(),
                source: source.id,
                target: target.id,
                derived: true,
                order: 0,
              },
            ],
          },
          nodeId,
        )
        setDraftId(target.id)
      }
      if (
        !prepareOnly &&
        (selected || !target.data.imageAnalysis?.modelId) &&
        model &&
        (target.data.imageAnalysis?.modelId !== model.id ||
          target.data.imageAnalysis.modelRevision !== model.revision)
      ) {
        editor.commands.setImageAnalysisModel(
          target.id,
          target.data.imageAnalysis!.requestId,
          model.id,
          model.revision,
        )
      }
      await save.controller.flush()
      if (prepareOnly) {
        onBusyChange?.(false)
        onClose()
        openWorkspace('image.reverse', target.id)
        void flow.fitView({
          nodes: [{ id: target.id }],
          maxZoom: flow.getZoom(),
          duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180,
        })
        return
      }
      const a = editor.read().nodes.find((n) => n.id === target.id)?.data.imageAnalysis
      if (!a) throw new Error('反推节点已改变或删除')
      if (!a.modelId || !a.modelRevision || !models.data?.available)
        throw new Error('请选择支持图像理解的模型')
      await submitAgentRun({
        expectedRevision: 0,
        requestId: a.requestId,
        modelId: a.modelId,
        modelRevision: a.modelRevision,
        imageToolId: 'reverse-prompt',
        text: marker + '[image 1]',
        parts: [
          { type: 'text', text: marker },
          { type: 'image', nodeId: a.sourceNodeId, assetId: a.sourceAssetId },
        ],
        pluginIds: [],
        mediaOptions: {
          permissionMode: 'manual',
          context: { canvasId: contextId, selectedNodeIds: [a.sourceNodeId] },
        },
      })
      await cache.invalidateQueries({ queryKey: ['image-analysis-run', a.requestId, contextId] })
    } catch (e) {
      await save.controller.rejectExternalWrite(e)
      setError(e instanceof Error ? e.message : '反推提交失败')
    } finally {
      setBusy(false)
      onBusyChange?.(false)
    }
  }
  const prepareFromMenu = useEffectEvent(() => {
    void prepareOrSubmit(true)
  })
  useEffect(() => {
    if (node?.type !== 'image' || autoPrepared.current || !models.isSuccess || !save || !personal)
      return
    autoPrepared.current = true
    prepareFromMenu()
  }, [node, models.isSuccess, save, personal])
  async function apply() {
    if (!save || !result || !answer || busy) return
    setBusy(true)
    onBusyChange?.(true)
    try {
      await save.controller.beforeOperation()
      const current = editor.read().nodes.find((n) => n.id === result.id)
      if (
        !current ||
        current.data.imageAnalysis?.requestId !== analysis?.requestId ||
        (current.data.text && current.data.text !== answer)
      )
        throw new Error('文本已编辑，可以复制下方结果')
      editor.commands.edit(result.id, answer)
      await save.controller.flush()
      onBusyChange?.(false)
      onClose()
      editor.commands.select(result.id)
    } catch (e) {
      await save.controller.rejectExternalWrite(e)
      setError(e instanceof Error ? e.message : '保存失败')
    } finally {
      setBusy(false)
      onBusyChange?.(false)
    }
  }
  return (
    <InlineImageTool
      label="反推提示词"
      busy={busy}
      onClose={onClose}
      restoreFocus={() =>
        document
          .querySelector<HTMLElement>('.react-flow__node[data-id="' + CSS.escape(nodeId) + '"]')
          ?.focus({ preventScroll: true })
      }
    >
      <NodeToolbar nodeId={nodeId} isVisible position={Position.Bottom} offset={12}>
        <section
          ref={panel}
          data-canvas-controls
          className="nodrag nopan nowheel pointer-events-auto grid w-[min(440px,calc(100vw-24px))] gap-2 overflow-hidden rounded-composer border border-line bg-panel p-3 text-sm text-foreground shadow-panel"
        >
          <header className="flex items-center gap-2 border-b border-line pb-2">
            <Button
              variant="ghost"
              size="icon"
              aria-label="关闭反推提示词"
              disabled={busy}
              onClick={onClose}
            >
              <X className="size-3.5" />
            </Button>
            <strong className="font-medium">反推提示词</strong>
          </header>
          {!personal && <p role="status">图像反推使用个人画布的视觉模型服务</p>}
          {personal && !run.data && (
            <Select
              value={model?.id ?? ''}
              disabled={busy || !enabled.length || (!!analysis && !run.isSuccess)}
              onValueChange={setSelected}
            >
              <SelectTrigger aria-label="图像理解模型" className="w-fit">
                {selectedLabel || '暂无可用视觉模型'}
              </SelectTrigger>
              <SelectContent data-canvas-controls className="z-[140]">
                {options.map((option) => (
                  <ModelSelectItem key={option.item.id} option={option} />
                ))}
              </SelectContent>
            </Select>
          )}
          {run.data && (
            <span role="status">
              {{
                succeeded: '反推完成',
                queued: '排队中',
                running: '正在反推',
                failed: '反推失败',
                cancelled: '已取消',
              }[run.data.run.status as string] ?? run.data.run.status}
            </span>
          )}
          {answer && (
            <textarea
              aria-label="反推结果"
              readOnly
              rows={7}
              className="rounded-control bg-surface p-2"
              value={answer}
            />
          )}
          {(error || run.isError || models.isError) && (
            <FormError>{error || '读取失败，请重试'}</FormError>
          )}
          {answer ? (
            <Button
              onClick={() => void apply()}
              disabled={busy}
              className="min-h-8 rounded-control bg-muted"
            >
              写入文本节点
            </Button>
          ) : (
            !run.data && (
              <Button
                disabled={
                  !personal ||
                  busy ||
                  (!!analysis && !run.isSuccess) ||
                  (node?.type !== 'image' && (!model || !models.data?.available))
                }
                className="min-h-8 rounded-control bg-muted"
                onClick={() => void prepareOrSubmit(node?.type === 'image')}
              >
                {busy ? '提交中' : node?.type === 'image' ? '创建反推节点' : '开始反推'}
              </Button>
            )
          )}
        </section>
      </NodeToolbar>
    </InlineImageTool>
  )
}
