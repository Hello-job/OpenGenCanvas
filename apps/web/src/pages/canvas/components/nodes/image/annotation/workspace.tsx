import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { useReactFlow } from '@xyflow/react'
import { useContext, useEffect, useRef, useState } from 'react'
import { useBlocker } from '@tanstack/react-router'
import { useStore } from 'zustand'
import { PersistenceContext, useCanvasEditor } from '@/pages/canvas/components/context'
import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
import { useAnnotationController } from '@/pages/canvas/hooks/use-image-annotation-controller'
import { createImageEditOperation } from '@/pages/canvas/editor/image/edit-operation'
import { composeImageWithAnnotation } from '@/pages/canvas/editor/image/annotation/compose'
import { uploadAnnotatedImage } from '@/services/api/image-assets'
import { AnnotationPanel } from './panel'

export default function AnnotationWorkspace({ nodeId, onClose, onBusyChange }: ToolWorkspaceProps) {
  const confirmAction = useAppConfirmation()

  const editor = useCanvasEditor()
  const flow = useReactFlow()
  const persistence = useContext(PersistenceContext)
  const [source] = useState(() => editor.read().nodes.find((n) => n.id === nodeId))
  const asset = source?.data.result
  const [operation] = useState(() => {
    if (!asset || !persistence) throw new Error('图片或保存服务不可用')
    return createImageEditOperation(
      editor,
      persistence.controller,
      { nodeId, assetId: asset.id, hydration: editor.read().hydration },
      uploadAnnotatedImage,
      '标注',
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
  const ratio = asset ? asset.width / asset.height : 1
  const controller = useAnnotationController({
    open: true,
    sourceImageUrl: asset?.url ?? '',
    ratio,
    locked: busy || operation.frozen || invalid,
  })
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
      busyRef.current && !(await confirmAction('标注尚未保存，仍要离开？')),
    enableBeforeUnload: () => busyRef.current,
  })
  const save = async () => {
    if (busyRef.current || invalid) return
    busyRef.current = true
    onBusyChange?.(true)
    setBusy(true)
    setError('')
    try {
      const id = await operation.run(() => {
        const overlay = controller.exportOverlayCanvas()
        if (!overlay || !asset) throw new Error('请先添加标注')
        return composeImageWithAnnotation(asset.url, overlay)
      })
      if (id && mounted.current) {
        focusTarget.current = id
        onBusyChange?.(false)
        onClose()
        void flow.fitView({
          nodes: [{ id }],
          maxZoom: flow.getZoom(),
          duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180,
        })
      }
    } catch (reason) {
      if (mounted.current) setError(reason instanceof Error ? reason.message : '标注保存失败')
    } finally {
      busyRef.current = false
      onBusyChange?.(false)
      if (mounted.current) setBusy(false)
    }
  }
  return (
    <AnnotationPanel
      nodeId={nodeId}
      sourceUrl={asset?.url ?? ''}
      ratio={ratio}
      controller={controller}
      locked={busy || operation.frozen || invalid}
      busy={busy}
      unavailable={invalid}
      error={error || (invalid ? '原图或编辑资格已改变，请关闭后重试' : '')}
      onSave={() => void save()}
      onClose={onClose}
      restoreFocus={() =>
        document
          .querySelector<HTMLElement>(
            `.react-flow__node[data-id="${CSS.escape(focusTarget.current)}"]`,
          )
          ?.focus({ preventScroll: true })
      }
    />
  )
}
