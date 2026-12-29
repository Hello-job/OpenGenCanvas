import { useState } from 'react'
import { useNotifications } from '@opengencanvas/ui/components/ui/toast-provider'
import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import type { EditorHistoryEntry } from '../document/types'
import { renderEditorDocument, type LoadEditorImage } from '../fabric/render-document'
import { canvasToBlob, getCanvasExportFileName } from './download'
import { downloadBlob } from '@/lib/media/download'

export function useEditorExport(
  { canvasSize, background, elements }: EditorHistoryEntry,
  loadImage: LoadEditorImage,
) {
  const toast = useNotifications()
  const { t } = useI18n()
  const [exportRatio, setExportRatio] = useState(1)

  const renderImage = () =>
    renderEditorDocument(canvasSize, background, elements, loadImage, exportRatio)
  const renderMarkup = () =>
    renderEditorDocument(
      canvasSize,
      null,
      elements.filter((el) => el.type !== 'image'),
      loadImage,
      1,
    )

  async function exportFile(format: 'png' | 'jpg' | 'psd') {
    try {
      let blob: Blob | null
      if (format === 'psd') {
        const { exportEditorPsd } = await import('./psd-export')
        blob = await exportEditorPsd(canvasSize, background, elements, loadImage)
      } else {
        const canvas = await renderImage()
        blob = await canvasToBlob(canvas, format === 'png' ? 'image/png' : 'image/jpeg', 0.92)
      }
      if (!blob) throw new Error(t('canvas.imageEditor.exportError'))
      downloadBlob(blob, getCanvasExportFileName(format))
    } catch {
      toast.error(t('canvas.imageEditor.exportError'))
    }
  }
  return {
    renderImage,
    renderMarkup,
    exportRatio,
    setExportRatio,
    exportFile,
  }
}
