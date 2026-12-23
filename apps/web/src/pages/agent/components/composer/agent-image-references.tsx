import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable'
import { ReferenceTile } from '@/components/prompt/reference-tile'

export function AgentImageReferences({
  ids,
  supportsImages,
  disabled,
  reorder,
  remove,
  insert,
  focus,
}: {
  ids: string[]
  supportsImages?: boolean
  disabled: boolean
  reorder: (ids: string[]) => void
  insert: (id: string) => void
  remove: (id: string) => void
  focus?: (id: string) => void
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const move = (from: number, to: number) => {
    if (disabled || from < 0 || to < 0 || from === to || to >= ids.length) return
    reorder(arrayMove(ids, from, to))
  }
  if (!ids.length) return null
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={({ active, over }) => {
        if (over) move(ids.indexOf(String(active.id)), ids.indexOf(String(over.id)))
      }}
      accessibility={{
        screenReaderInstructions: {
          draggable: '按空格开始排序，方向键移动，再按空格确认，Escape 取消。',
        },
        announcements: {
          onDragStart: () => '开始排序消息图片',
          onDragOver: ({ over }) =>
            over ? `移动到第 ${ids.indexOf(String(over.id)) + 1} 位` : undefined,
          onDragEnd: () => '图片顺序和引用编号已更新',
          onDragCancel: () => '已取消排序',
        },
      }}
    >
      <SortableContext items={ids} strategy={rectSortingStrategy}>
        <div role="group" aria-label="消息图片" className="flex flex-wrap gap-2 px-2 pb-2">
          {ids.map((id, index) => (
            <ReferenceTile
              key={id}
              compact
              id={id}
              label={`消息图片 ${index + 1}`}
              insert={insert}
              focus={focus}
              preview={
                <>
                  <img
                    src={`/api/v1/image-assets/${id}`}
                    alt={`图片 ${index + 1}`}
                    className="max-h-40 w-48 rounded-lg object-contain"
                  />
                  {supportsImages === false && (
                    <span className="block w-48 px-1 py-1 text-sm text-soft">
                      当前对话只读取文字。需要分析画面时，请补充图片描述。
                    </span>
                  )}
                </>
              }
              index={index}
              count={ids.length}
              disabled={disabled}
              move={move}
              remove={remove}
            >
              <img
                alt=""
                draggable={false}
                src={`/api/v1/image-assets/${id}`}
                className="size-full object-cover"
              />
            </ReferenceTile>
          ))}
        </div>
      </SortableContext>
    </DndContext>
  )
}
