import { agentMessages } from '@/i18n/messages/agent'
import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  EditorContext,
  PersistenceContext,
  ReferenceFocusContext,
} from '@/pages/canvas/components/context'
import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { AgentMediaRequest } from '@opengencanvas/client/types/agent'

const focusedResults = new WeakMap<CanvasEditor, Set<string>>()
const noopSubscribe = () => () => {}

export function useAgentImageResult(request: AgentMediaRequest) {
  const editor = useContext(EditorContext)
  const persistence = useContext(PersistenceContext)
  const focus = useContext(ReferenceFocusContext)
  const asset = request.generation?.status === 'succeeded' ? request.generation.result : undefined
  const nodeId = useSyncExternalStore(
    editor?.document.subscribe ?? noopSubscribe,
    () =>
      asset &&
      editor
        ?.read()
        .nodes.find((node) => node.type === 'image' && node.data.result?.id === asset.id)?.id,
    () => undefined,
  )
  const writable = useSyncExternalStore(
    editor?.session.subscribe ?? noopSubscribe,
    () => editor?.read().writable ?? false,
    () => false,
  )
  // Reading an already saved result must preserve the restored canvas viewport.
  const restored = useRef(!!nodeId)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  useEffect(() => {
    if (restored.current || !editor || !focus || !nodeId || !asset) return
    const seen = focusedResults.get(editor) ?? new Set<string>()
    focusedResults.set(editor, seen)
    if (seen.has(asset.id)) return
    const frame = requestAnimationFrame(() => {
      seen.add(asset.id)
      focus(nodeId)
    })
    return () => cancelAnimationFrame(frame)
  }, [asset, editor, focus, nodeId])

  const add = useCallback(async () => {
    if (lock.current || !asset || !editor || !persistence) return
    lock.current = true
    setBusy(true)
    setError('')
    const hydration = editor.read().hydration
    try {
      await persistence.controller.beforeOperation()
      const state = editor.read()
      if (!state.writable || state.hydration !== hydration)
        throw new Error(agentMessages.canvasOperation.editAccessChanged)
      const existing = state.nodes.find(
        (node) => node.type === 'image' && node.data.result?.id === asset.id,
      )
      if (!existing) {
        restored.current = false
        focusedResults.get(editor)?.delete(asset.id)
        editor.commands.insertNode({
          id: request.id,
          type: 'image',
          schemaVersion: 1,
          name: request.modelName,
          position: { x: Math.max(0, ...state.nodes.map((node) => node.position.x + 600)), y: 0 },
          data: { text: '', prompt: request.prompt, result: asset },
        })
      }
      await persistence.controller.flush()
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : agentMessages.canvasOperation.imagePlacementFailed,
      )
    } finally {
      setBusy(false)
      lock.current = false
    }
  }, [asset, editor, persistence, request.id, request.modelName, request.prompt])
  return { nodeId, inCanvas: !!editor, writable, busy, error, add }
}
