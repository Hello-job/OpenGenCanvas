import { ModelSelectItem } from '@opengencanvas/ui/components/platform/tool-model-picker'
import { modelChoices } from '@opengencanvas/client/lib/models/parameters'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { useContext, useEffect, useRef, useState } from 'react'
import { useBlocker } from '@tanstack/react-router'
import { NodeToolbar, Position, useReactFlow } from '@xyflow/react'
import { useStore } from 'zustand'
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  Trash2,
  X,
} from 'lucide-react'
import { PersistenceContext, useCanvasEditor } from '@/pages/canvas/components/context'
import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
import { InlineImageTool } from '@/pages/canvas/components/tools/inline-image-tool'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Input } from '@opengencanvas/ui/components/ui/input'
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
} from '@opengencanvas/ui/components/ui/beui/select'
import { useImageWorkspaceFit } from '@/pages/canvas/hooks/use-image-workspace-fit'
import { useInlineImageFrame } from '@/pages/canvas/hooks/use-inline-image-frame'
import { useImageNodeTask } from '@/pages/canvas/hooks/use-canvas-image-data'
import { useCanvasModels } from '@/pages/canvas/hooks/use-canvas-data'
import { operationModels } from '@/pages/canvas/editor/image/operations'
import { repaintSettings } from '@/pages/canvas/editor/image/repaint/settings'
import { createImageToolOperation } from '@/pages/canvas/editor/image/tool-generation'
import { createImageTask } from '@/services/api/image-generation'
import { uploadLayerComposition } from '@/services/api/image-assets'
import { createLayerMergeOperation } from '@/pages/canvas/editor/image/layers/operation'
import { transformLayer } from '@/pages/canvas/editor/image/layers/geometry'
import { composeLayers } from '@/pages/canvas/editor/image/layers/compose'
import { taskLabel } from '@/pages/canvas/editor/image/generation'
import {
  patchLayer,
  reorderLayer,
  type ImageLayer,
  type LayerComposition,
} from '@/pages/canvas/editor/image/layers/document'
import { LayerScene } from './scene'

export function LayerEditor({ nodeId, onClose, onBusyChange }: ToolWorkspaceProps) {
  const confirmAction = useAppConfirmation()

  const editor = useCanvasEditor(),
    persistence = useContext(PersistenceContext),
    flow = useReactFlow()
  const node = useStore(editor.document, (s) => s.nodes.find((n) => n.id === nodeId))
  const writable = useStore(editor.session, (s) => s.writable)
  const doc = node?.data.layerComposition
  const [selected, setSelected] = useState(() => doc?.layers[1]?.id ?? doc?.layers[0]?.id ?? '')
  const [transient, setTransient] = useState<LayerComposition | null>(null)
  const [operationState, setOperationState] = useState({
    frozen: false,
    merge: false,
    redraw: false,
  })
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [instruction, setInstruction] = useState('')
  const panel = useRef<HTMLElement>(null)
  useImageWorkspaceFit(nodeId, panel)
  const rect = useInlineImageFrame(nodeId, doc ? doc.width / doc.height : 1)
  const layer = doc?.layers.find((l) => l.id === selected) ?? doc?.layers[0]
  const redrawTask = useImageNodeTask(editor, layer?.redrawNodeId ?? '')
  const { catalog } = useCanvasModels(editor),
    models = operationModels(catalog, 'layer-redraw')
  const [modelId, setModelId] = useState(() => models[0]?.id ?? '')
  const selectedModel = models.find((model) => model.id === modelId)
  const { options, selectedLabel } = modelChoices(models, selectedModel)
  const merge = useRef<ReturnType<typeof createLayerMergeOperation> | null>(null)
  const redraw = useRef<{
    operation: ReturnType<typeof createImageToolOperation>
    sourceId: string
    assetId: string
    layerId: string
  } | null>(null)
  const extraction = useRef<string | undefined>(undefined)
  const pending = useRef(false),
    mounted = useRef(true)
  const action = useRef<{
    pointer: number
    x: number
    y: number
    doc: LayerComposition
    layer: ImageLayer
    corner?: string
  } | null>(null)
  const locked = busy || !writable || operationState.frozen
  useBlocker({
    shouldBlockFn: async () =>
      pending.current && !(await confirmAction('图层操作尚未完成，仍要离开？')),
    enableBeforeUnload: () => pending.current,
  })
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      merge.current?.dispose()
      redraw.current?.operation.dispose()
    }
  }, [])
  if (!doc || !node || !layer) return null
  const change = (next: LayerComposition, assets = node.data.layerAssets) => {
    if (!writable) return
    editor.commands.setLayerComposition(nodeId, next, assets)
  }
  const patch = (value: Partial<ImageLayer>) => change(patchLayer(doc, layer.id, value))
  const perform = async (fn: () => Promise<void>) => {
    if (pending.current || !writable || !persistence) return
    pending.current = true
    setBusy(true)
    setError('')
    onBusyChange?.(true)
    try {
      await fn()
    } catch (reason) {
      await persistence.controller.rejectExternalWrite(reason)
      if (mounted.current) setError(reason instanceof Error ? reason.message : '操作失败，请重试')
    } finally {
      editor.commands.select(nodeId)
      setOperationState({
        frozen: !!merge.current?.frozen || !!redraw.current?.operation.frozen,
        merge: !!merge.current,
        redraw: !!redraw.current,
      })
      pending.current = false
      onBusyChange?.(false)
      if (mounted.current) setBusy(false)
    }
  }
  const extract = (id: string, position?: { x: number; y: number }, detach = false) =>
    perform(async () => {
      extraction.current ??= editor.commands.extractLayer(nodeId, id, position, detach)
      if (!extraction.current || !editor.read().nodes.some((n) => n.id === extraction.current))
        throw new Error('结果节点已删除或撤销')
      await persistence!.controller.flush()
      extraction.current = undefined
    })
  const start = (
    event: React.PointerEvent<HTMLButtonElement>,
    value: ImageLayer,
    corner?: string,
  ) => {
    if (locked) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    setSelected(value.id)
    action.current = {
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      doc,
      layer: value,
      corner,
    }
  }
  const moving = (event: React.PointerEvent<HTMLDivElement>) => {
    const a = action.current
    if (!a || a.pointer !== event.pointerId || !rect) return
    const patch = transformLayer(
      a.layer,
      doc,
      ((event.clientX - a.x) / rect.width) * doc.width,
      ((event.clientY - a.y) / rect.height) * doc.height,
      a.corner,
    )
    setTransient(patchLayer(a.doc, a.layer.id, patch))
  }
  const finish = (event: React.PointerEvent<HTMLDivElement>) => {
    const a = action.current
    if (!a || a.pointer !== event.pointerId) return
    action.current = null
    setTransient(null)
    if (editor.read().nodes.find((n) => n.id === nodeId)?.data.layerComposition !== a.doc) {
      setError('图层已更新，请重试')
      return
    }
    if (!writable) return
    const outside =
      rect &&
      (event.clientX < rect.left - 8 ||
        event.clientX > rect.left + rect.width + 8 ||
        event.clientY < rect.top - 8 ||
        event.clientY > rect.top + rect.height + 8)
    if (outside && !a.corner) {
      void extract(
        a.layer.id,
        flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }),
        true,
      )
      return
    }
    if (transient) change(transient)
  }
  const key = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    value: ImageLayer,
    corner?: string,
  ) => {
    const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
      event.key
    ]
    if (!delta || locked) return
    event.preventDefault()
    event.stopPropagation()
    setSelected(value.id)
    const step = event.shiftKey ? 10 : 1
    change(
      patchLayer(
        doc,
        value.id,
        transformLayer(value, doc, delta[0] * step, delta[1] * step, corner),
      ),
    )
  }

  const generate = () =>
    perform(async () => {
      if (!redraw.current) {
        const model = models.find((m) => m.id === modelId)
        if (!model || !instruction.trim()) throw new Error('请选择模型并填写重绘要求')
        const sourceId = editor.commands.extractLayer(nodeId, layer.id)
        if (!sourceId) throw new Error('图层素材不可用')
        const operation = createImageToolOperation(
          editor,
          persistence!.controller,
          { nodeId: sourceId, assetId: layer.assetId, hydration: editor.read().hydration },
          createImageTask,
          '图层重绘',
        )
        redraw.current = { operation, sourceId, assetId: layer.assetId, layerId: layer.id }
        change(patchLayer(doc, layer.id, { redrawNodeId: operation.nodeId }))
      }
      const r = redraw.current,
        model = models.find((m) => m.id === modelId)
      const result = await r.operation.run({
        prompt: instruction.trim(),
        settings: model
          ? repaintSettings(
              model,
              undefined,
              (layer.width * doc.width) / (layer.height * doc.height),
            )
          : undefined,
        imageOperation: { kind: 'layer-redraw', sourceAssetId: r.assetId },
      })
      if (result) {
        r.operation.dispose()
        redraw.current = null
        setInstruction('')
      }
      editor.commands.select(nodeId)
    })
  const apply = () => {
    if (
      locked ||
      redrawTask?.status !== 'succeeded' ||
      redrawTask.kind === 'audio' ||
      redrawTask.imageOperation?.kind !== 'layer-redraw' ||
      redrawTask.imageOperation.sourceAssetId !== layer.assetId ||
      !redrawTask.result ||
      redrawTask.result.contentType !== 'image/png'
    )
      return
    const result = redrawTask.result,
      next = patchLayer(doc, layer.id, { assetId: result.id, redrawNodeId: undefined })
    const assets = [...(node.data.layerAssets ?? []), result]
    change(next, next.layers.map((l) => assets.find((a) => a.id === l.assetId)!).filter(Boolean))
  }
  const compose = async () => {
    let result: string | undefined
    await perform(async () => {
      merge.current ??= createLayerMergeOperation(
        editor,
        persistence!.controller,
        nodeId,
        uploadLayerComposition,
      )
      result = await merge.current.run(() => composeLayers(doc))
    })
    if (result && mounted.current) {
      onClose()
      editor.commands.select(result)
      void flow.fitView({ nodes: [{ id: result }], maxZoom: flow.getZoom(), duration: 0 })
    }
  }
  return (
    <InlineImageTool
      label="编辑图层"
      busy={busy}
      onClose={onClose}
      restoreFocus={() =>
        document
          .querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(nodeId)}"]`)
          ?.focus({ preventScroll: true })
      }
    >
      {rect && (
        <div
          className="pointer-events-auto fixed bg-surface-raised"
          style={rect}
          onPointerMove={moving}
          onPointerUp={finish}
          onPointerCancel={() => {
            action.current = null
            setTransient(null)
          }}
        >
          <LayerScene
            doc={transient ?? doc}
            selected={layer.id}
            disabled={locked}
            onStart={start}
            onKey={key}
          />
        </div>
      )}
      <NodeToolbar nodeId={nodeId} isVisible position={Position.Bottom} offset={12}>
        <section
          ref={panel}
          data-canvas-controls
          className="nodrag nopan pointer-events-auto w-[480px] max-w-[calc(100vw-24px)] overflow-hidden rounded-2xl border border-line bg-panel text-sm text-foreground shadow-panel"
        >
          <div className="flex flex-wrap items-center gap-1 border-b border-line p-2">
            <Select value={layer.id} disabled={locked} onValueChange={setSelected}>
              <SelectTrigger aria-label="选择图层" className="h-8 w-32">
                <span className="truncate">{layer.name}</span>
              </SelectTrigger>
              <SelectContent>
                {doc.layers.map((l) => (
                  <SelectItem key={l.id} value={l.id} label={l.name}>
                    {l.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <IconButton
              aria-label={layer.visible ? '隐藏图层' : '显示图层'}
              disabled={locked}
              onClick={() => patch({ visible: !layer.visible })}
            >
              {layer.visible ? <Eye /> : <EyeOff />}
            </IconButton>
            <IconButton
              aria-label="图层上移"
              disabled={
                locked ||
                doc.layers.indexOf(layer) === 0 ||
                doc.layers.indexOf(layer) === doc.layers.length - 1
              }
              onClick={() => change(reorderLayer(doc, layer.id, 1))}
            >
              <ArrowUp />
            </IconButton>
            <IconButton
              aria-label="图层下移"
              disabled={locked || doc.layers.indexOf(layer) <= 1}
              onClick={() => change(reorderLayer(doc, layer.id, -1))}
            >
              <ArrowDown />
            </IconButton>
            <IconButton
              aria-label="水平翻转图层"
              disabled={locked}
              onClick={() => patch({ flipX: !layer.flipX })}
            >
              <FlipHorizontal2 />
            </IconButton>
            <IconButton
              aria-label="垂直翻转图层"
              disabled={locked}
              onClick={() => patch({ flipY: !layer.flipY })}
            >
              <FlipVertical2 />
            </IconButton>
            <IconButton
              aria-label="删除图层"
              disabled={locked || doc.layers.indexOf(layer) === 0}
              onClick={() =>
                change({ ...doc, layers: doc.layers.filter((l) => l.id !== layer.id) })
              }
            >
              <Trash2 />
            </IconButton>
          </div>
          <fieldset disabled={locked} className="grid grid-cols-3 gap-2 border-0 p-2">
            <label className="min-w-0">
              名称
              <Input
                aria-label="图层名称"
                value={layer.name}
                maxLength={200}
                onChange={(event) => patch({ name: event.target.value })}
                className="h-8 w-full"
              />
            </label>
            <label className="min-w-0">
              旋转
              <Input
                aria-label="图层旋转"
                type="number"
                min={-360}
                max={360}
                value={layer.rotation}
                onChange={(event) => patch({ rotation: Number(event.target.value) })}
                className="h-8 w-full"
              />
            </label>
            <label className="min-w-0">
              不透明度
              <Input
                aria-label="图层不透明度"
                type="number"
                min={0}
                max={100}
                value={Math.round(layer.opacity * 100)}
                onChange={(event) => patch({ opacity: Number(event.target.value) / 100 })}
                className="h-8 w-full"
              />
            </label>
          </fieldset>
          {doc.layers.indexOf(layer) > 0 && (
            <div className="border-t border-line p-2">
              <textarea
                aria-label="图层重绘要求"
                placeholder="重绘要求"
                rows={2}
                maxLength={9000}
                value={instruction}
                disabled={locked}
                onChange={(event) => setInstruction(event.target.value)}
                className="block w-full resize-none bg-transparent p-1 text-sm outline-none focus:outline-none focus-visible:outline-none"
              />
              <div className="flex flex-wrap items-center justify-end gap-1">
                <Select value={modelId} disabled={locked} onValueChange={setModelId}>
                  <SelectTrigger
                    aria-label="图层重绘模型"
                    className="h-8 max-w-52 border-0 bg-transparent"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <ModelIcon model={selectedModel ?? { kind: 'image' }} />
                      <span className="truncate">{selectedLabel || '选择模型'}</span>
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    {options.map((option) => (
                      <ModelSelectItem key={option.item.id} option={option} />
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  className="min-h-8 px-2"
                  disabled={
                    busy ||
                    !writable ||
                    operationState.merge ||
                    (!operationState.redraw &&
                      !layer.redrawNodeId &&
                      (!instruction.trim() || !modelId))
                  }
                  onClick={() =>
                    layer.redrawNodeId && !operationState.redraw
                      ? (editor.commands.select(layer.redrawNodeId),
                        void flow.fitView({ nodes: [{ id: layer.redrawNodeId }], duration: 0 }))
                      : void generate()
                  }
                >
                  {operationState.redraw ? '重试提交' : layer.redrawNodeId ? '查看重绘' : '重绘'}
                </Button>
                {layer.redrawNodeId && (
                  <Button
                    className="min-h-8 px-2"
                    disabled={locked}
                    onClick={() => patch({ redrawNodeId: undefined })}
                  >
                    保留原图层
                  </Button>
                )}
                {redrawTask?.status === 'succeeded' &&
                  redrawTask.kind !== 'audio' &&
                  redrawTask.imageOperation?.sourceAssetId === layer.assetId && (
                    <Button className="min-h-8 px-2" disabled={locked} onClick={apply}>
                      应用重绘
                    </Button>
                  )}
              </div>
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-1 border-t border-line p-2">
            <Button
              className="min-h-8 px-2"
              disabled={locked}
              onClick={() => void extract(layer.id)}
            >
              取出图片
            </Button>
            <Button
              className="min-h-8 px-2"
              disabled={busy || !writable}
              onClick={() => void perform(() => persistence!.controller.flush())}
            >
              保存
            </Button>
            <Button
              className="min-h-8 px-2"
              disabled={busy || !writable || operationState.redraw}
              onClick={() => void compose()}
            >
              {operationState.merge ? '重试合成' : '合成图片'}
            </Button>
            <IconButton aria-label="关闭图层编辑" disabled={busy} onClick={onClose}>
              <X />
            </IconButton>
          </div>
          {redrawTask && redrawTask.status !== 'succeeded' && (
            <p
              role={['failed', 'uncertain'].includes(redrawTask.status) ? 'alert' : 'status'}
              className="px-3 pb-2 text-soft"
            >
              {taskLabel(redrawTask)}
            </p>
          )}
          {error && <FormError>{error}</FormError>}
        </section>
      </NodeToolbar>
    </InlineImageTool>
  )
}
