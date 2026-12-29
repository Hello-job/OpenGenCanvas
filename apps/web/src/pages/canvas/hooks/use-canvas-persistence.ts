import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { useEffect, useState } from 'react'
import { useBlocker } from '@tanstack/react-router'
import { CanvasSaveController, type SaveStatus } from '@/pages/canvas/editor/save-controller'
import type { createCanvasEditor } from '@/pages/canvas/editor/editor'

export function useCanvasPersistence(
  store: ReturnType<typeof createCanvasEditor>,
  userId: string,
  canvasId: string,
) {
  const confirmAction = useAppConfirmation()

  const [status, setStatus] = useState<SaveStatus>({
    mode: 'loading',
    message: '',
    localSaved: false,
    hasRecovery: false,
  })
  const [controller] = useState(() => new CanvasSaveController(store, userId, canvasId, setStatus))
  useEffect(() => {
    void controller.start()
    const hide = () => controller.hide()
    const visible = () => {
      if (document.visibilityState === 'hidden') void controller.flush().catch(() => {})
      else void controller.renew()
    }
    const show = () => void controller.renew()
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', show)
    window.addEventListener('online', show)
    document.addEventListener('visibilitychange', visible)
    return () => {
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', show)
      window.removeEventListener('online', show)
      document.removeEventListener('visibilitychange', visible)
      controller.stop()
    }
  }, [controller])
  useBlocker({
    shouldBlockFn: async () => {
      if (!store.read().writable || !controller.dirty) return false
      try {
        await controller.flush()
        return false
      } catch {
        return !(await confirmAction('保存尚未完成，仍要离开画布？'))
      }
    },
    enableBeforeUnload: () => controller.needsUnloadWarning,
  })
  return { controller, status, userId }
}
