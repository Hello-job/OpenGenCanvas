import type { CanvasNode } from '../document'
import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type { UploadObserver } from '@/services/api/media-assets'
import type { MediaAsset, MediaUploadInput } from '@/types/media'
import { textDataFits } from '../nodes/text-document'
import { validateMediaFile } from './files'

export function createMediaUploadOperation(
  editor: CanvasEditor,
  persistence: Pick<CanvasSaveController, 'beforeOperation' | 'flush' | 'rejectExternalWrite'>,
  file: File,
  position: { x: number; y: number },
  upload: (
    input: MediaUploadInput,
    file: Blob,
    signal?: AbortSignal,
    observer?: UploadObserver,
  ) => Promise<MediaAsset>,
  target?: { id: string; expected?: string },
  progress?: (percent: number) => void,
  insertMedia?: (node: CanvasNode) => void,
) {
  const hydration = editor.read().hydration,
    id = target?.id ?? crypto.randomUUID()
  let abort = new AbortController()
  let input: MediaUploadInput | undefined, asset: MediaAsset | undefined, bytes: Blob | undefined
  let inserted = false,
    disposed = false,
    running = false
  const observer: UploadObserver = { progress, refresh: () => persistence.beforeOperation() }
  const check = () => {
    const state = editor.read()
    if (disposed || state.hydration !== hydration || !state.writable)
      throw new Error('画布编辑资格已改变，请重新上传')
    if (inserted && !state.nodes.some((node) => node.id === id))
      throw new Error('素材节点已删除或撤销')
    if (!inserted && !target && state.nodes.length >= 1000)
      throw new Error('画布最多支持 1000 个节点')
  }
  return {
    get inserted() {
      return inserted
    },
    pause() {
      if (!inserted) abort.abort()
    },
    dispose() {
      disposed = true
      abort.abort()
      if (!asset && input?.kind === 'video' && bytes && bytes.size > 4 * 1024 * 1024) {
        const request = input.requestId
        void import('@/services/api/media-assets')
          .then((m) => m.discardMediaParts(request))
          .catch(() => {})
      }
    },
    async run() {
      if (running) return
      running = true
      if (abort.signal.aborted) abort = new AbortController()
      try {
        check()
        if (
          !inserted &&
          !target &&
          !insertMedia &&
          /\.(pdf|txt|md|json|csv|srt|vtt)$/i.test(file.name)
        ) {
          const pdf = /\.pdf$/i.test(file.name)
          if (!file.size || (!pdf && file.size > 400000)) throw new Error('文本文件为空或过大')
          const text = pdf
            ? await import('@/services/api/media-assets').then((m) =>
                m.extractCanvasPDF(file, abort.signal),
              )
            : new TextDecoder('utf-8', { fatal: true })
                .decode(await file.arrayBuffer())
                .replace(/\r\n?/g, '\n')
          if (!textDataFits({ text })) throw new Error('文本含无效字符或超过保存上限，请拆分后重试')
          check()
          editor.commands.insertNode({
            id,
            type: 'text',
            schemaVersion: 1,
            name: file.name.trim().slice(0, 200) || '文本',
            position,
            data: { text, prompt: '' },
          })
          inserted = true
        }
        if (!inserted) {
          const kind = validateMediaFile(file)
          if (target && editor.read().nodes.find((n) => n.id === id)?.type !== kind)
            throw new Error('请选择与节点类型相符的文件')
          bytes ??=
            kind === 'video'
              ? await import('@/lib/media/video/engine').then((module) =>
                  module.normalizeVideo(file, abort.signal),
                )
              : file
          check()
          input ??= {
            ...(await persistence.beforeOperation()),
            requestId: crypto.randomUUID(),
            kind,
            purpose: 'upload',
          }
          check()
          abort.signal.throwIfAborted()
          asset ??= await upload(input, bytes!, abort.signal, observer)
          check()
          if (target) editor.commands.replaceMedia(id, asset, target.expected)
          else {
            const insert = insertMedia ?? editor.commands.insertNode
            insert({
              id,
              type: kind,
              schemaVersion: 1,
              name: (
                file.name.replace(/\.[^.]+$/, '').trim() ||
                { image: '图片', video: '视频', audio: '音频' }[kind]
              ).slice(0, 200),
              position,
              data: { text: '', prompt: '', result: asset },
            })
          }
          inserted = true
        }
        await persistence.flush()
        check()
        return id
      } catch (error) {
        if (!abort.signal.aborted) await persistence.rejectExternalWrite(error)
        throw error
      } finally {
        running = false
      }
    },
  }
}
