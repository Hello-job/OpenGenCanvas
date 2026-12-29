import type { GenerationSettings } from '@opengencanvas/client/lib/models/parameters'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { useContext, useEffect, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { useReactFlow } from '@xyflow/react'
import { useBlocker } from '@tanstack/react-router'
import { PersistenceContext, useCanvasEditor } from '@/pages/canvas/components/context'
import { useCanvasModels } from '@/pages/canvas/hooks/use-canvas-data'
import { createImageToolOperation } from '@/pages/canvas/editor/image/tool-generation'
import { operationModels, type ImageOperation } from '@/pages/canvas/editor/image/operations'
import { repaintSettings } from '@/pages/canvas/editor/image/repaint/settings'
import { createImageTask } from '@/services/api/image-generation'
import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'

export function useImageOperation(
  { nodeId, onClose, onBusyChange }: ToolWorkspaceProps,
  kind: ImageOperation['kind'],
) {
  const confirmAction = useAppConfirmation()

  const editor = useCanvasEditor(),
    persistence = useContext(PersistenceContext),
    flow = useReactFlow()
  const { catalog } = useCanvasModels(editor)
  const models = operationModels(catalog, kind)
  const [source] = useState(() => editor.read().nodes.find((n) => n.id === nodeId))
  const asset = source?.data.result
  const label =
    kind === 'expand'
      ? '扩图'
      : kind === 'layers'
        ? '分层'
        : kind === 'layer-redraw'
          ? '图层重绘'
          : '抠图'
  const [selection, setSettings] = useState<GenerationSettings>()
  const model = selection
    ? models.find((m) => m.id === selection.modelId)
    : (models.find((m) => m.id === source?.data.generation?.modelId) ?? models[0])
  const settings = model
    ? (selection ??
      repaintSettings(model, source?.data.generation, asset ? asset.width / asset.height : 1))
    : undefined
  const [operation] = useState(() => {
    if (!asset || !persistence) throw new Error('图片或保存服务不可用')
    return createImageToolOperation(
      editor,
      persistence.controller,
      { nodeId, assetId: asset.id, hydration: editor.read().hydration },
      createImageTask,
      label,
    )
  })
  const writable = useStore(editor.session, (s) => s.writable)
  const current = useStore(
    editor.document,
    (s) => s.nodes.find((n) => n.id === nodeId)?.data.result?.id,
  )
  const invalid = !writable || current !== asset?.id
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const pending = useRef(false),
    mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    operation.activate()
    return () => {
      mounted.current = false
      operation.dispose()
    }
  }, [operation])
  useBlocker({
    shouldBlockFn: async () =>
      pending.current && !(await confirmAction('生成尚未提交完成，仍要离开？')),
    enableBeforeUnload: () => pending.current,
  })
  const submit = async (prompt: string, imageOperation: ImageOperation, count = 1) => {
    if (pending.current || invalid) return
    pending.current = true
    setBusy(true)
    onBusyChange?.(true)
    setError('')
    try {
      const id = await operation.run({ prompt, settings, imageOperation, count })
      if (id && mounted.current) {
        onBusyChange?.(false)
        onClose()
        void flow.fitView({
          nodes: [{ id }],
          maxZoom: flow.getZoom(),
          duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180,
        })
      }
    } catch (reason) {
      if (mounted.current) {
        if (editor.read().nodes.some((node) => node.id === nodeId)) editor.commands.select(nodeId)
        setError(reason instanceof Error ? reason.message : '生成提交失败')
      }
    } finally {
      pending.current = false
      onBusyChange?.(false)
      if (mounted.current) setBusy(false)
    }
  }
  return {
    asset,
    label,
    models,
    settings,
    setSettings,
    busy,
    invalid,
    error,
    operation,
    submit,
    locked: busy || operation.frozen || invalid,
  }
}
