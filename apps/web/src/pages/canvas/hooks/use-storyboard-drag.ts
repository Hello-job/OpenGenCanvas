import { useReactFlow } from '@xyflow/react'
import { useCanvasEditor } from '@/pages/canvas/components/context'

const mime = 'application/x-opengencanvas-storyboard'
export function useStoryboardDrag(groupId: string, slot: number, writable: boolean) {
  const editor = useCanvasEditor(),
    flow = useReactFlow()
  return {
    onDragStart: (event: React.DragEvent) => {
      if (!writable) {
        event.preventDefault()
        return
      }
      event.stopPropagation()
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData(mime, JSON.stringify({ groupId, slot }))
    },
    onDragOver: (event: React.DragEvent) => {
      if (!writable || !event.dataTransfer.types.includes(mime)) return
      event.preventDefault()
      event.stopPropagation()
      event.dataTransfer.dropEffect = 'move'
    },
    onDrop: (event: React.DragEvent) => {
      if (!writable || !event.dataTransfer.types.includes(mime)) return
      event.preventDefault()
      event.stopPropagation()
      try {
        const source = JSON.parse(event.dataTransfer.getData(mime))
        if (source.groupId === groupId && Number.isInteger(source.slot))
          editor.commands.swapStorySlots(groupId, source.slot, slot)
      } catch {
        /* Ignore unrelated drag payloads. */
      }
    },
    onDragEnd: (event: React.DragEvent) => {
      if (
        !writable ||
        event.dataTransfer.dropEffect !== 'none' ||
        (!event.clientX && !event.clientY)
      )
        return
      const group = editor.read().nodes.find((node) => node.id === groupId),
        grid = group?.data.storyboard
      if (!group || !grid?.slots[slot]) return
      const rect = document
        .querySelector(`[data-id="${CSS.escape(groupId)}"].react-flow__node`)
        ?.getBoundingClientRect()
      if (
        rect &&
        (event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom)
      ) {
        editor.commands.detachStorySlot(
          groupId,
          slot,
          flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }),
        )
      }
    },
  }
}
