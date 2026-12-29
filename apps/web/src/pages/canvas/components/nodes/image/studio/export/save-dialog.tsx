import { useId, useRef } from 'react'
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectValue,
  SelectItem,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/pages/canvas/components/nodes/image/studio/ui'
import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import type { EditorSession } from '../use-editor-session'
import type { CanvasSize } from '../document/types'

export function SaveDialog({
  persistence,
  downloads,
  canvasSize,
}: {
  persistence: EditorSession['persistence']
  downloads: EditorSession['downloads']
  canvasSize: CanvasSize
}) {
  const safeButton = useRef<HTMLButtonElement>(null)
  const descriptionId = useId()
  const { t } = useI18n()
  const { saveDialog, setSaveDialog, loading, discardAndClose, handleSave } = persistence
  const { exportRatio, setExportRatio } = downloads
  return (
    <Dialog
      open={saveDialog !== null}
      onOpenChange={(open) => {
        if (!open && !loading) setSaveDialog(null)
      }}
    >
      <DialogContent
        role={saveDialog === 'exit' ? 'alertdialog' : 'dialog'}
        aria-describedby={descriptionId}
        className="p-6"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          safeButton.current?.focus()
        }}
      >
        <DialogTitle className="pr-7 text-sm font-semibold">
          {t(
            saveDialog === 'exit'
              ? 'canvas.imageEditor.unsaved'
              : 'canvas.imageEditor.saveDocument',
          )}
        </DialogTitle>
        <div className="my-5 flex flex-wrap items-center gap-4 text-sm">
          <label className="flex items-center gap-2">
            {t('canvas.imageEditor.exportRatio')}
            <Select
              disabled={loading}
              value={String(exportRatio)}
              onValueChange={(value) => setExportRatio(Number(value))}
            >
              <SelectTrigger
                aria-label={t('canvas.imageEditor.exportRatio')}
                className="h-8 w-auto"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[0.5, 0.75, 1, 1.5, 2, 3].map((ratio) => (
                  <SelectItem key={ratio} value={String(ratio)}>
                    {ratio}×
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <DialogDescription id={descriptionId}>
            {t('canvas.imageEditor.size')} {Math.max(1, Math.round(canvasSize.width * exportRatio))}{' '}
            × {Math.max(1, Math.round(canvasSize.height * exportRatio))} px
          </DialogDescription>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            ref={safeButton}
            size="sm"
            variant="ghost"
            disabled={loading}
            onClick={() => setSaveDialog(null)}
          >
            {t('canvas.imageEditor.cancel')}
          </Button>
          {saveDialog === 'exit' && (
            <Button
              size="sm"
              variant="outline"
              className="text-destructive"
              disabled={loading}
              onClick={discardAndClose}
            >
              {t('canvas.imageEditor.discard')}
            </Button>
          )}
          <Button
            size="sm"
            disabled={loading}
            onClick={() => void handleSave(saveDialog === 'exit')}
          >
            {loading
              ? t('canvas.imageEditor.processing')
              : t(
                  saveDialog === 'exit'
                    ? 'canvas.imageEditor.saveAndClose'
                    : 'canvas.annotation.save',
                )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
