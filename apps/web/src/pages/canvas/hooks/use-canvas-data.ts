import { skipToken, useQuery } from '@tanstack/react-query'
import { useRef, useEffect } from 'react'
import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'

const emptyModels: ModelTemplate[] = []
export function useCanvasModels(editor: CanvasEditor) {
  const query = useQuery<{ models: ModelTemplate[]; status: string }>(
    {
      queryKey: editor.modelsKey,
      queryFn: skipToken,
      enabled: false,
    },
    editor.queryClient,
  )
  return {
    catalog: query.isError ? emptyModels : (query.data?.models ?? emptyModels),
    catalogStatus: query.isError ? '模型列表加载失败' : (query.data?.status ?? '正在加载…'),
  }
}
export function useCanvasHistory(editor: CanvasEditor) {
  const owner = useRef(Symbol('canvas-input'))
  useEffect(() => () => editor.commands.endHistory(owner.current), [editor])
  return {
    begin: () => editor.commands.beginHistory(owner.current),
    end: () => editor.commands.endHistory(owner.current),
  }
}
