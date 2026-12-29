import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { useBlocker } from '@tanstack/react-router'
import { useContext, useEffect, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { useReactFlow } from '@xyflow/react'
import { PersistenceContext, useCanvasEditor } from '@/pages/canvas/components/context'
import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
import { useCanvasModels } from '@/pages/canvas/hooks/use-canvas-data'
import { useRepaintController } from '@/pages/canvas/hooks/use-image-repaint-controller'
import { createRepaintOperation } from '@/pages/canvas/editor/image/repaint/operation'
import { composeImageWithTransparentMask } from '@/pages/canvas/editor/image/repaint/compose'
import { repaintModels, repaintSettings } from '@/pages/canvas/editor/image/repaint/settings'
import { uploadRepaintImage } from '@/services/api/image-assets'
import { createImageTask } from '@/services/api/image-generation'
import { RepaintControls } from './controls'
import { RepaintPanel } from './panel'

export default function RepaintWorkspace({
  nodeId,
  onClose,
  onBusyChange,
  label = '重绘',
  initialPrompt = '',
  editablePrompt = true,
}: ToolWorkspaceProps & { label?: string; initialPrompt?: string; editablePrompt?: boolean }) {
  const confirmAction = useAppConfirmation()

  const editor = useCanvasEditor(),
    persistence = useContext(PersistenceContext),
    flow = useReactFlow()
  const { catalog } = useCanvasModels(editor)
  const models = repaintModels(catalog)
  const [source] = useState(() => editor.read().nodes.find((n) => n.id === nodeId))
  const asset = source?.data.result
  const ratio = asset ? asset.width / asset.height : 1
  const [settings, setSettings] = useState(() => {
    const model = models.find((m) => m.id === source?.data.generation?.modelId) ?? models[0]
    return model ? repaintSettings(model, source?.data.generation, ratio) : undefined
  })
  const [prompt, setPrompt] = useState(initialPrompt)
  const [operation] = useState(() => {
    if (!asset || !persistence) throw new Error('图片或保存服务不可用')
    return createRepaintOperation(
      editor,
      persistence.controller,
      { nodeId, assetId: asset.id, hydration: editor.read().hydration },
      uploadRepaintImage,
      createImageTask,
      label,
    )
  })
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const busyRef = useRef(false),
    mounted = useRef(true),
    focusTarget = useRef(nodeId)
  const writable = useStore(editor.session, (s) => s.writable)
  const node = useStore(editor.document, (s) => s.nodes.find((n) => n.id === nodeId))
  const invalid = !writable || (!operation.inserted && node?.data.result?.id !== asset?.id)
  const controller = useRepaintController(
    asset?.url ?? '',
    ratio,
    busy || operation.frozen || invalid,
  )
  useEffect(() => {
    if (!operation.frozen) setError('')
  }, [controller.history, prompt, settings, operation])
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
      busyRef.current ? !(await confirmAction(`${label}尚未完成，仍要离开画布？`)) : false,
    enableBeforeUnload: () => busyRef.current,
  })
  const submit = async () => {
    if (busyRef.current) return
    busyRef.current = true
    onBusyChange?.(true)
    setBusy(true)
    setError('')
    try {
      const id = await operation.run({ prompt, settings }, () =>
        composeImageWithTransparentMask(asset!.url, controller.exportMask()),
      )
      if (!id || !mounted.current) return
      focusTarget.current = id
      onBusyChange?.(false)
      onClose()
      void flow.fitView({
        nodes: [{ id }],
        duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180,
        maxZoom: flow.getZoom(),
      })
    } catch (reason) {
      if (mounted.current)
        setError(reason instanceof Error ? reason.message : `${label}失败，请重试`)
    } finally {
      busyRef.current = false
      onBusyChange?.(false)
      if (mounted.current) setBusy(false)
    }
  }
  return (
    <RepaintPanel
      label={label}
      editablePrompt={editablePrompt}
      nodeId={nodeId}
      ratio={ratio}
      controller={controller}
      prompt={prompt}
      setPrompt={setPrompt}
      busy={busy}
      frozen={operation.frozen}
      unavailable={invalid}
      inserted={operation.inserted}
      error={error || (invalid ? '原图或编辑资格已改变，请关闭后重试' : '')}
      submitLabel={
        operation.frozen
          ? { upload: '重试上传', save: '重试保存', submit: '重试提交' }[operation.phase]
          : label
      }
      onClose={onClose}
      onSubmit={() => void submit()}
      restoreFocus={() =>
        document
          .querySelector<HTMLElement>(
            `.react-flow__node[data-id="${CSS.escape(focusTarget.current)}"]`,
          )
          ?.focus({ preventScroll: true })
      }
      controls={
        <RepaintControls
          label={label}
          models={models}
          settings={settings}
          onChange={setSettings}
          ratio={ratio}
          disabled={busy || operation.frozen || invalid}
        />
      }
    />
  )
}
