import type { QueryClient } from '@tanstack/react-query'
import {
  createImageExecutionStore,
  type ImageSubmission,
} from '@/pages/canvas/store/canvas-image-execution-store'
import type { ImageTask } from '@opengencanvas/client/types/image-generation'
import type { CanvasDocument, CanvasNode } from '../document'
import type { SavedNode } from '@/types/canvas'
import { mergeTasks, reconcileResults } from './task-cache'

type ImageRuntimeHost = {
  queryClient: QueryClient
  scope: string
  document: () => CanvasDocument
  writable: () => boolean
  applyResults: () => void
  insertNode: (node: CanvasNode) => void
}
const emptyTasks: Record<string, ImageTask> = {}

export function createImageRuntime(host: ImageRuntimeHost) {
  const state = createImageExecutionStore()
  const authoritativeVersions = new Map<string, number>()
  const tasksKey = ['canvas-image-tasks', host.scope] as const
  host.queryClient.setQueryData(tasksKey, emptyTasks)
  const tasks = () =>
    host.queryClient.getQueryData<Record<string, ImageTask>>(tasksKey) ?? emptyTasks
  const isMedia = (id: string) =>
    host
      .document()
      .nodes.some(
        (n) => n.id === id && (n.type === 'image' || n.type === 'video' || n.type === 'audio'),
      )
  const runtime = {
    state,
    tasksKey,
    read: () => ({ ...state.getState(), tasks: tasks() }),
    reconcile: (document: CanvasDocument) =>
      reconcileResults(document, state.getState().nodeTasks, tasks()),
    load(nodes: SavedNode[], serverNodes: SavedNode[] = [], preserveSubmissions = false) {
      const authoritative = new Map(
        serverNodes
          .filter((n) => n.type === 'image' || n.type === 'video' || n.type === 'audio')
          .map((n) => [n.id, n.taskId]),
      )
      authoritativeVersions.clear()
      for (const n of serverNodes) authoritativeVersions.set(n.id, n.version ?? 0)
      const existing = new Set(nodes.map((n) => n.id))
      state.setState((current) => ({
        nodeTasks: Object.fromEntries(
          nodes.flatMap((n) => {
            const id = authoritative.has(n.id) ? authoritative.get(n.id) : n.taskId
            return id &&
              (n.type === 'image' ||
                ((n.type === 'video' || n.type === 'audio') &&
                  /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)))
              ? [[n.id, id]]
              : []
          }),
        ),
        submissions: preserveSubmissions
          ? Object.fromEntries(
              Object.entries(current.submissions).filter(([id]) => existing.has(id)),
            )
          : {},
      }))
    },
    setSubmission(id: string, submission: ImageSubmission) {
      if (!isMedia(id)) return
      state.setState((current) => ({ submissions: { ...current.submissions, [id]: submission } }))
    },
    dismissShortfall(id: string, requestId: string) {
      const submission = state.getState().submissions[id]
      if (
        submission?.input.requestId !== requestId ||
        submission.errorCode !== 'credit_insufficient' ||
        submission.retryable
      )
        return
      state.setState((current) => ({ submissions: { ...current.submissions, [id]: undefined } }))
    },
    acceptTask(id: string, task: ImageTask, submittedVersion?: number) {
      // Accepted work can outlive deletion or a lease loss; retain task history, never recreate nodes.
      const currentBinding = state.getState().nodeTasks[id]
      const superseded =
        submittedVersion !== undefined &&
        (authoritativeVersions.get(id) ?? 0) > submittedVersion + 1 &&
        currentBinding !== task.id
      if (
        !superseded &&
        host.document().nodes.some((n) => n.id === id && n.type === (task.kind ?? 'image'))
      )
        state.setState((current) => ({
          nodeTasks: { ...current.nodeTasks, [id]: task.id },
          submissions: { ...current.submissions, [id]: undefined },
        }))
      else if (state.getState().submissions[id]?.input.requestId === task.requestId)
        state.setState((current) => ({ submissions: { ...current.submissions, [id]: undefined } }))
      runtime.receiveTasks([task])
    },
    receiveTasks(values: ImageTask[]) {
      host.queryClient.setQueryData(tasksKey, (old: Record<string, ImageTask> = emptyTasks) =>
        mergeTasks(old, values),
      )
      host.applyResults()
    },
    restoreTask(task: ImageTask, position: CanvasNode['position']) {
      if (!host.writable()) return
      const id = crypto.randomUUID()
      host.insertNode({
        id,
        type: task.kind ?? 'image',
        schemaVersion: 1,
        name: task.modelName,
        position,
        data: {
          text: '',
          prompt: task.prompt,
          result: task.result,
          imageOperation: 'imageOperation' in task ? task.imageOperation : undefined,
          ...(task.kind === 'audio' ? { audio: { mode: task.audioMode, drafts: {} } } : {}),
          generation: {
            modelId: task.modelId,
            templateRevision: task.templateRevision,
            parameters: { ...task.parameters },
            drafts: {},
          },
        },
      })
      runtime.acceptTask(id, task)
    },
  }
  return runtime
}
