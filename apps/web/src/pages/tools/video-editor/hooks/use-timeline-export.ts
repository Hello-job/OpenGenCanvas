import { useEffect, useRef, useState } from 'react'
import { useNotifications } from '@opengencanvas/ui/components/ui/toast-provider'
import type { ProjectExportActions } from '@/components/video-editor/components/workspace/edit-export-menu'
import type { VideoEditDocument } from '@/components/video-editor/types'
import { previewDuration } from '@/components/video-editor/utils/timeline'
import { useI18n } from '@/components/video-editor/video-editor-context'
import { downloadEditedVideo } from '../runtime/download-video'
import type { TimelineExportFormat } from '../runtime/export-timeline-archive'

type SavePicker = (options: {
  suggestedName: string
  types: { description: string; accept: Record<string, string[]> }[]
}) => Promise<FileSystemFileHandle>

const exportLabels = {
  xml: 'videoEditor.exportTimelineXml',
  materials: 'videoEditor.exportTimelineMaterials',
  jianying: 'videoEditor.exportJianying',
  resolve: 'videoEditor.exportResolve',
  premiere: 'videoEditor.exportPremiere',
  'final-cut': 'videoEditor.exportFinalCut',
} as const

const exportGroups = [
  {
    id: 'timeline',
    label: 'videoEditor.exportTimelineGroup',
    formats: ['xml', 'materials'],
  },
  {
    id: 'apps',
    label: 'videoEditor.exportAppsGroup',
    formats: ['jianying', 'resolve', 'premiere', 'final-cut'],
  },
] as const
const readmeLabels = {
  xml: 'videoEditor.timelineXmlReadme',
  materials: 'videoEditor.timelineMaterialsReadme',
  jianying: 'videoEditor.jianyingReadme',
  resolve: 'videoEditor.resolveReadme',
  premiere: 'videoEditor.premiereReadme',
  'final-cut': 'videoEditor.finalCutReadme',
} as const

export function useTimelineExport({
  doc,
  title,
  disabled,
  readOnly,
}: {
  doc: VideoEditDocument
  title?: string
  disabled: boolean
  readOnly: boolean
}): ProjectExportActions {
  const { t } = useI18n()
  const toast = useNotifications()
  const controller = useRef<AbortController | null>(null)
  const [packing, setPacking] = useState(false)
  useEffect(() => () => controller.current?.abort(), [readOnly])
  const unavailable = disabled || readOnly || !previewDuration(doc)
  const save = async (format: TimelineExportFormat) => {
    if (unavailable || controller.current) return
    const name = (title?.trim() || t('videoEditor.editorTitle')).replace(/[\\/:*?"<>|]/g, '-')
    const filename = format === 'premiere' ? name : `${name}-${format}`
    const current = new AbortController()
    controller.current = current
    const { signal } = current
    setPacking(true)
    try {
      let handle: FileSystemFileHandle | undefined
      const browser = window as Window & { showSaveFilePicker?: SavePicker }
      if (browser.showSaveFilePicker) {
        try {
          handle = await browser.showSaveFilePicker({
            suggestedName: `${filename}.zip`,
            types: [
              {
                description: t(exportLabels[format]),
                accept: { 'application/zip': ['.zip'] },
              },
            ],
          })
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') return
          toast.info(t('videoEditor.projectSaveFallback'))
        }
      }
      signal.throwIfAborted()
      const { exportTimeline } = await import('../runtime/export-timeline-archive')
      const bytes = await exportTimeline(doc, name, format, t(readmeLabels[format]), signal)
      signal.throwIfAborted()
      const blob = new Blob([new Uint8Array(bytes)], {
        type: 'application/zip',
      })
      if (handle) {
        try {
          const stream = await handle.createWritable()
          await blob.stream().pipeTo(stream, { signal })
          toast.info(t('videoEditor.projectSaved'))
          return
        } catch {
          signal.throwIfAborted()
          toast.info(t('videoEditor.projectSaveFallback'))
        }
      }
      downloadEditedVideo(blob, filename, 'zip')
    } catch {
      if (!signal.aborted) toast.error(t('videoEditor.projectExportFailed'))
    } finally {
      controller.current = null
      setPacking(false)
    }
  }
  return {
    packing,
    groups: packing
      ? [
          {
            id: 'cancel',
            actions: [
              {
                id: 'cancel',
                label: t('videoEditor.cancelProjectExport'),
                onSelect: () => controller.current?.abort(),
              },
            ],
          },
        ]
      : exportGroups.map((group) => ({
          id: group.id,
          label: t(group.label),
          actions: group.formats.map((format) => ({
            id: format,
            label: t(exportLabels[format]),

            disabled: unavailable,
            onSelect: () => void save(format),
          })),
        })),
  }
}
