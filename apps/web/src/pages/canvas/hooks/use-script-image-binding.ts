import { useContext, useState } from 'react'
import { useStore } from 'zustand'
import { PersistenceContext, useCanvasEditor } from '@/pages/canvas/components/context'
import {
  bindScriptImage,
  scriptImageBinding,
  resetScriptCharacterImage,
  type ScriptImageTarget,
} from '@/pages/canvas/editor/script/image-binding'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import { APIError } from '@opengencanvas/client/services/api/auth'

export function useScriptImageBinding(nodeId: string, target: ScriptImageTarget) {
  const editor = useCanvasEditor(),
    persistence = useContext(PersistenceContext)
  const nodes = useStore(editor.document, (s) => s.nodes),
    writable = useStore(editor.session, (s) => s.writable)
  const [hydration] = useState(() => editor.read().hydration)
  const source = nodes.find((n) => n.id === nodeId)
  const resolve = () => {
    const state = editor.read(),
      node = state.nodes.find((n) => n.id === nodeId)
    if (!state.writable || state.hydration !== hydration || !node?.data.script)
      throw new Error('脚本已删除、重新载入或当前只读')
    scriptImageBinding(node.data.script, target)
    return { state, node, doc: node.data.script }
  }
  const bind = async (image: ImageAsset | undefined, expected?: string) => {
    if (!persistence) throw new Error('保存服务不可用')
    const { state, node, doc } = resolve()
    editor.commands.setScript(nodeId, bindScriptImage(doc, target, image, state.nodes, expected))
    if (image) {
      const saved = editor.snapshot().nodes.find((n) => n.id === node.id)!
      editor.receiveScriptAssets([{ ...saved, scriptAssets: [image] }])
    }
    try {
      await persistence.controller.flush()
    } catch (e) {
      if (e instanceof APIError && [409, 423].includes(e.status))
        await persistence.controller.rejectExternalWrite(e)
      throw e
    }
  }
  const reset = async () => {
    if (!persistence) throw new Error('保存服务不可用')
    const { doc } = resolve()
    editor.commands.setScript(nodeId, resetScriptCharacterImage(doc, target))
    try {
      await persistence.controller.flush()
    } catch (e) {
      if (e instanceof APIError && [409, 423].includes(e.status))
        await persistence.controller.rejectExternalWrite(e)
      throw e
    }
  }
  return { editor, source, nodes, writable, resolve, bind, reset }
}
