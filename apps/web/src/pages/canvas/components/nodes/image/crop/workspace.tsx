import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { useBlocker } from '@tanstack/react-router'
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { useReactFlow } from '@xyflow/react'
import { useCanvasEditor, PersistenceContext } from '@/pages/canvas/components/context'
import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
import { useCropController } from '@/pages/canvas/hooks/use-image-crop-controller'
import { createImageEditOperation } from '@/pages/canvas/editor/image/edit-operation'
import { uploadCroppedImage } from '@/services/api/image-assets'
import { CropPanel } from './panel'

export default function CropWorkspace({ nodeId, onClose, onBusyChange }: ToolWorkspaceProps) {
  const confirmAction = useAppConfirmation()

  const editor = useCanvasEditor()
  const persistence = useContext(PersistenceContext)
  const flow = useReactFlow()
  const [source] = useState(
    () => editor.read().nodes.find((node) => node.id === nodeId)?.data.result,
  )
  const cardRef = useRef<HTMLDivElement | null>(null)
  const canvasRoot = useRef<HTMLElement | null>(null)
  const focusTarget = useRef(nodeId)
  const [operation] = useState(() => {
    if (!source || !persistence) throw new Error('图片或保存服务不可用')
    return createImageEditOperation(
      editor,
      persistence.controller,
      { nodeId, assetId: source.id, hydration: editor.read().hydration },
      uploadCroppedImage,
      '裁剪',
    )
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const busyRef = useRef(false)
  const mounted = useRef(true)
  const writable = useStore(editor.session, (state) => state.writable)
  const node = useStore(editor.document, (state) =>
    state.nodes.find((value) => value.id === nodeId),
  )
  // Resolving the DOM anchor belongs to the workspace, never the document store.
  useEffect(() => {
    mounted.current = true
    operation.activate()
    return () => {
      mounted.current = false
      operation.dispose()
    }
  }, [operation])
  // Layout measurement in the controller runs after this ref has been resolved.
  useLayoutEffect(() => {
    cardRef.current = document.querySelector<HTMLDivElement>(
      `.react-flow__node[data-id="${CSS.escape(nodeId)}"]`,
    )
    canvasRoot.current = cardRef.current?.closest<HTMLElement>('.canvas-workspace') ?? null
  }, [nodeId])
  const controller = useCropController({
    open: true,
    sourceImageUrl: source?.url ?? '',
    ratio: source ? source.width / source.height : 1,
    cardRef,
  })
  const invalid = !writable || node?.data.result?.id !== source?.id
  useBlocker({
    shouldBlockFn: async () =>
      busyRef.current ? !(await confirmAction('裁剪尚未完成，仍要离开画布？')) : false,
    enableBeforeUnload: () => busyRef.current,
  })
  const confirm = async () => {
    if (busyRef.current) return
    busyRef.current = true
    onBusyChange?.(true)
    setBusy(true)
    setError('')
    try {
      const id = await operation.run(controller.exportCroppedBlob)
      if (!mounted.current || !id) return
      focusTarget.current = id
      onBusyChange?.(false)
      onClose()
      void flow.fitView({
        nodes: [{ id }],
        duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180,
        maxZoom: flow.getZoom(),
      })
    } catch (reason) {
      if (mounted.current) setError(reason instanceof Error ? reason.message : '裁剪失败，请重试')
    } finally {
      busyRef.current = false
      onBusyChange?.(false)
      if (mounted.current) setBusy(false)
    }
  }
  return (
    <CropPanel
      sourceImageUrl={source?.url ?? ''}
      controller={controller}
      submitting={busy}
      frozen={operation.frozen}
      unavailable={invalid}
      inserted={operation.inserted}
      error={error || (invalid ? '原图或编辑资格已改变，请关闭后重新打开裁剪' : '')}
      restoreFocus={() => {
        const root = canvasRoot.current
        if (root?.isConnected)
          (
            root.querySelector<HTMLElement>(
              `.react-flow__node[data-id="${CSS.escape(focusTarget.current)}"]`,
            ) ?? root
          ).focus({ preventScroll: true })
      }}
      onClose={onClose}
      onConfirm={() => void confirm()}
    />
  )
}
