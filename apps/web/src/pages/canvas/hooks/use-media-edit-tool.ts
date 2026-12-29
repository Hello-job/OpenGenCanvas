import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { isAudioAsset } from '@/pages/canvas/editor/audio/assets'
import { useContext, useEffect, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { useReactFlow } from '@xyflow/react'
import { useBlocker } from '@tanstack/react-router'
import { PersistenceContext, useCanvasEditor } from '@/pages/canvas/components/context'
import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
import {
  createMediaEditOperation,
  type MediaEditResult,
} from '@/pages/canvas/editor/media/edit-operation'
import { uploadCanvasMedia } from '@/services/api/media-assets'

export function useMediaEditTool(
  { nodeId, onClose, onBusyChange }: ToolWorkspaceProps,
  purpose: 'trim' | 'frame' | 'separate' | 'trim-audio',
) {
  const confirmAction = useAppConfirmation()

  const editor = useCanvasEditor(),
    persistence = useContext(PersistenceContext),
    flow = useReactFlow()
  const [asset] = useState(
    () => editor.read().nodes.find((node) => node.id === nodeId)?.data.result,
  )
  const [operation] = useState(() => {
    const kind = purpose === 'trim-audio' ? 'audio' : 'video'
    if (
      !persistence ||
      (kind === 'video' ? asset?.contentType !== 'video/mp4' : !isAudioAsset(asset))
    )
      throw new Error('素材或保存服务不可用')
    return createMediaEditOperation(
      editor,
      persistence.controller,
      { nodeId, assetId: asset!.id, hydration: editor.read().hydration, kind },
      purpose,
      uploadCanvasMedia,
    )
  })
  const writable = useStore(editor.session, (state) => state.writable)
  const current = useStore(
    editor.document,
    (state) => state.nodes.find((node) => node.id === nodeId)?.data.result?.id,
  )
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [progress, setProgress] = useState<number | null>(null)
  const mounted = useRef(true),
    pending = useRef(false),
    abort = useRef(new AbortController()),
    focusId = useRef(nodeId)
  const invalid = !writable || (!operation.inserted && current !== asset?.id)
  useEffect(() => {
    mounted.current = true
    operation.activate()
    return () => {
      mounted.current = false
      operation.dispose()
      abort.current.abort()
    }
  }, [operation])
  useBlocker({
    shouldBlockFn: async () =>
      pending.current && !(await confirmAction('素材尚未保存完成，仍要离开？')),
    enableBeforeUnload: () => pending.current,
  })
  const close = () => {
    if (pending.current && operation.frozen) return
    abort.current.abort()
    pending.current = false
    onBusyChange?.(false)
    onClose()
  }
  const run = async (
    exportMedia: (
      signal: AbortSignal,
      progress: (value: number | null) => void,
    ) => Promise<MediaEditResult[]>,
  ) => {
    if (pending.current || invalid) return
    abort.current = new AbortController()
    pending.current = true
    onBusyChange?.(true)
    setBusy(true)
    setError('')
    setProgress(null)
    try {
      const ids = await operation.run(() =>
        exportMedia(abort.current.signal, (value) => {
          if (mounted.current) setProgress(value)
        }),
      )
      if (ids?.length && mounted.current) {
        focusId.current = ids[0]
        onBusyChange?.(false)
        onClose()
        void flow.fitView({
          nodes: ids.map((id) => ({ id })),
          maxZoom: 1,
          padding: 0.3,
          duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180,
        })
      }
    } catch (reason) {
      if (mounted.current && !abort.current.signal.aborted)
        setError(reason instanceof Error ? reason.message : '素材处理失败，请重试')
    } finally {
      pending.current = false
      onBusyChange?.(false)
      if (mounted.current) setBusy(false)
    }
  }
  return {
    asset,
    busy,
    error: error || (invalid ? '原素材或编辑资格已改变，请关闭后重试' : ''),
    invalid,
    progress,
    operation,
    close,
    run,
    restoreFocus: () =>
      document
        .querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(focusId.current)}"]`)
        ?.focus({ preventScroll: true }),
  }
}
