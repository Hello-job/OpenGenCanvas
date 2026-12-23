import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type { MediaAsset, MediaUploadInput } from '@/types/media'
import { validateMediaFile } from './files'

export function createMediaUploadOperation(
  editor: CanvasEditor,
  persistence: Pick<CanvasSaveController, 'beforeOperation' | 'flush' | 'rejectExternalWrite'>,
  file: File,
  position: { x: number; y: number },
  upload: (input: MediaUploadInput, file: Blob) => Promise<MediaAsset>,
) {
  const hydration = editor.read().hydration,
    id = crypto.randomUUID(),
    abort = new AbortController()
  let input: MediaUploadInput | undefined, asset: MediaAsset | undefined, bytes: Blob | undefined
  let inserted = false,
    disposed = false,
    running = false
  const check = () => {
    const state = editor.read()
    if (disposed || state.hydration !== hydration || !state.writable)
      throw new Error('画布编辑资格已改变，请重新上传')
    if (inserted && !state.nodes.some((node) => node.id === id))
      throw new Error('素材节点已删除或撤销')
    if (!inserted && state.nodes.length >= 1000) throw new Error('画布最多支持 1000 个节点')
  }
  return {
    dispose() {
      disposed = true
      abort.abort()
    },
    async run() {
      if (running) return
      running = true
      try {
        check()
        if (!inserted) {
          const kind = validateMediaFile(file)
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
          asset ??= await upload(input, bytes!)
          check()
          editor.commands.insertNode({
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
          inserted = true
        }
        await persistence.flush()
        check()
        return id
      } catch (error) {
        await persistence.rejectExternalWrite(error)
        throw error
      } finally {
        running = false
      }
    },
  }
}
