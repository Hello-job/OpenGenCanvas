import { useCallback } from 'react'
import type { Editor, Range } from '@tiptap/core'

// Resolve the typed @ in viewport coordinates, including canvas transforms and
// editor scrolling. Focusing the search field must not move this anchor.
export function usePromptReferenceAnchor(editor: Editor | null, range: Range | null) {
  const from = range?.from
  return useCallback(() => {
    if (!editor || editor.isDestroyed || from === undefined) return null
    const position = Math.min(from, editor.state.doc.content.size)
    const start = editor.view.coordsAtPos(position)
    return { left: start.left, top: start.top, width: 1, height: start.bottom - start.top }
  }, [editor, from])
}
