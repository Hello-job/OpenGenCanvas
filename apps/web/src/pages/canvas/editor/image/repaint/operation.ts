import { replaceEqualDeep } from '@tanstack/react-query'
import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type {
  ImageAsset,
  ImageTask,
  ImageTaskInput,
} from '@opengencanvas/client/types/image-generation'
import type { RepaintUploadInput } from '@/types/image-assets'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { GenerationSettings } from '@opengencanvas/client/lib/models/parameters'
import { imageResultPosition } from '@/pages/canvas/editor/image/result-position'
import { imageInput } from '@/pages/canvas/editor/image/generation'
import { validateRepaintSettings } from './settings'
import { APIError } from '@opengencanvas/client/services/api/auth'

// A dialog owns a single upload, result node and generation request. Each retry resumes the
// failed stage; it never regenerates IDs or resubmits an accepted billable request.
export function createRepaintOperation(
  editor: CanvasEditor,
  persistence: Pick<CanvasSaveController, 'beforeOperation' | 'flush' | 'rejectExternalWrite'>,
  target: { nodeId: string; assetId: string; hydration: number },
  upload: (input: RepaintUploadInput, blob: Blob) => Promise<ImageAsset>,
  generate: (input: ImageTaskInput) => Promise<ImageTask>,
  label = '重绘',
) {
  const nodeId = crypto.randomUUID()
  let prepared:
    | { input: RepaintUploadInput; blob: Blob; prompt: string; settings: GenerationSettings }
    | undefined
  let reference: ImageAsset | undefined
  let inserted = false,
    running = false,
    disposed = false,
    accepted = false
  let taskInput: ImageTaskInput | undefined
  let phase: 'upload' | 'save' | 'submit' = 'upload'
  const access = () => {
    const state = editor.read()
    if (disposed || state.hydration !== target.hydration || !state.writable)
      throw new Error(`画布编辑资格已改变，请重新打开${label}`)
    return state
  }
  const source = () => {
    const state = access()
    const node = state.nodes.find((n) => n.id === target.nodeId)
    if (node?.type !== 'image' || node.data.result?.id !== target.assetId)
      throw new Error(`原图已改变或删除，请重新打开${label}`)
    if (state.nodes.length >= 1000 || state.edges.length >= 4000)
      throw new Error('画布节点或连线数量已达上限')
    return node
  }
  const resultNode = () => {
    const node = access().nodes.find((n) => n.id === nodeId)
    if (!node) throw new Error('结果节点已删除或撤销')
    if (
      node.data.repaint?.inputAssetId !== reference?.id ||
      node.data.prompt !== prepared?.prompt ||
      replaceEqualDeep(prepared?.settings, node.data.generation) !== prepared?.settings
    )
      throw new Error('结果节点输入已改变，请返回画布确认后生成')
    return node
  }
  return {
    get frozen() {
      return !!prepared
    },
    get inserted() {
      return inserted
    },
    get phase() {
      return phase
    },
    activate() {
      disposed = false
    },
    dispose() {
      disposed = true
    },
    async run(
      draft: { prompt: string; settings?: GenerationSettings },
      exportBlob: () => Promise<Blob>,
    ) {
      if (running) return undefined
      running = true
      try {
        if (!inserted) {
          source()
          if (!prepared) {
            const settings = structuredClone(
              validateRepaintSettings(
                draft.prompt,
                draft.settings,
                editor.read().catalog,
                label !== '消除',
              ),
            )
            const prompt = draft.prompt.trim()
            const blob = await exportBlob()
            if (!blob.size || blob.size > 30 * 1024 * 1024)
              throw new Error('重绘图片导出失败或超过 30 MB')
            const scope = await persistence.beforeOperation()
            source()
            prepared = {
              blob,
              prompt,
              settings,
              input: {
                ...scope,
                requestId: crypto.randomUUID(),
                nodeId: target.nodeId,
                sourceAssetId: target.assetId,
              },
            }
          }
          reference ??= await upload(prepared.input, prepared.blob)
          const original = source()
          const node: CanvasNode = {
            id: nodeId,
            type: 'image',
            schemaVersion: 1,
            name: `${label}-${original.name}`.slice(0, 200),
            position: { x: 0, y: 0 },
            data: {
              text: '',
              prompt: prepared.prompt,
              imageRecipe: { id: label === '消除' ? 'erase' : 'repaint' },
              generation: structuredClone(prepared.settings),
              result: original.data.result,
              repaint: { sourceAssetId: target.assetId, inputAssetId: reference.id },
            },
          }
          node.position = imageResultPosition(
            original,
            node,
            editor.read().nodes,
            editor.read().catalog,
          )
          editor.commands.insertNode(node, original.id)
          inserted = true
        }
        phase = 'save'
        resultNode()
        await persistence.flush()
        resultNode()
        if (!accepted) {
          phase = 'submit'
          // Even an unknown-outcome retry checks the current editing entitlement; its body stays exact.
          const scope = await persistence.beforeOperation()
          resultNode()
          taskInput ??= {
            ...imageInput(editor.read(), editor.read().catalog, nodeId),
            ...scope,
            requestId: crypto.randomUUID(),
          }
          editor.images.setSubmission(nodeId, { input: taskInput, pending: true })
          let task: ImageTask
          try {
            task = await generate(taskInput)
          } catch (error) {
            editor.images.setSubmission(nodeId, {
              input: taskInput,
              pending: false,
              error: error instanceof Error ? error.message : '提交失败',
              retryable: !(error instanceof APIError) || error.status >= 500,
            })
            throw error
          }
          accepted = true
          if (editor.read().hydration === target.hydration) editor.images.acceptTask(nodeId, task)
          resultNode()
        }
        phase = 'save'
        await persistence.flush()
        resultNode()
        return nodeId
      } catch (error) {
        await persistence.rejectExternalWrite(error)
        throw error
      } finally {
        running = false
      }
    },
  }
}
