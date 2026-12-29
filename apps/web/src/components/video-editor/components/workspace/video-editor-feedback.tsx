import { useEffect, useId } from 'react'
import { useNotifications } from '@opengencanvas/ui/components/ui/toast-provider'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import type { useVideoEditor } from '../../hooks/use-video-editor'
import { useI18n } from '../../video-editor-context'

export function VideoEditorFeedback({
  session,
  onRetryPreview,
}: {
  session: ReturnType<typeof useVideoEditor>
  onRetryPreview: () => void
}) {
  const { t } = useI18n()
  const toast = useNotifications()
  const id = useId()
  const { feedback, error, missing, canRetryImport, busy, readOnly } = session
  let message = error
  if (!message && missing) message = t('videoEditor.missing')
  if (!message && canRetryImport && !busy) message = t('videoEditor.importIncomplete')

  useEffect(() => {
    if (!message) return
    const level = feedback?.level ?? (error ? 'error' : 'warning')
    toast[level === 'error' ? 'error' : 'info'](message, { id })
    return () => {
      toast.dismiss(id)
    }
  }, [id, feedback, error, message, toast])

  if (!canRetryImport && !feedback?.retryPreview) return null
  return (
    <Button
      variant="ghost"
      className="h-8 px-3"
      disabled={Boolean(busy) || readOnly}
      onClick={() => {
        if (canRetryImport) void session.retryImport()
        else {
          session.clearError()
          onRetryPreview()
        }
      }}
    >
      {t(canRetryImport ? 'videoEditor.retryImport' : 'videoEditor.retryPreview')}
    </Button>
  )
}
