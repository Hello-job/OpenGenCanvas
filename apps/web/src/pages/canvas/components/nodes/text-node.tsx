import { ImageStyleControl } from './image/recipes/style-control'
import { useToolWorkspace } from '@/pages/canvas/components/tools/workspace-context'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { useCanvasNodeWritable, useCanvasEditor } from '@/pages/canvas/components/context'
import { CanvasNodeShell } from '@/pages/canvas/components/canvas-node-shell'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { NodeViewProps } from './registry'
import { renderTextBlock, textContentClass } from './text/appearance'
import { TextNodeToolbar } from './text/node-toolbar'
import { TextResizeHandle } from './text/resize-handle'
import { TextEditor } from './text/editor'
import { readMarkdownText } from '@/pages/canvas/editor/nodes/text-document'

export const TextNode = memo(function TextNode(props: NodeViewProps) {
  const {
    node,
    selected,
    definition: { Icon, size },
  } = props
  const workspace = useToolWorkspace()
  const [editing, setEditing] = useState(false)
  const [preview, setPreview] = useState<typeof node.size>()
  const surface = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLButtonElement>(null)
  const canvas = useCanvasEditor()
  const writable = useCanvasNodeWritable(node.id)
  const single = useStore(canvas.session, (state) => state.selectedId === node.id)
  const resizable = useStore(
    canvas.session,
    (state) =>
      state.writable &&
      (!state.collaboration ||
        (state.collaborationReady &&
          !state.locks.some(
            (lock) => lock.nodeId === node.id && lock.sessionId !== state.collaborationSession,
          ))),
  )
  useEffect(() => {
    if (!resizable) setPreview(undefined)
  }, [resizable])
  const { richText, text, textColor } = node.data
  const content = useMemo(() => richText ?? readMarkdownText(text), [richText, text])
  const open = () => {
    canvas.commands.select(node.id)
    setEditing(true)
  }
  if (node.data.imageStyle)
    return (
      <CanvasNodeShell {...props}>
        <div className="nodrag grid size-full place-items-center">
          <ImageStyleControl node={node} />
        </div>
      </CanvasNodeShell>
    )
  return (
    <CanvasNodeShell
      {...props}
      sizeOverride={resizable ? preview : undefined}
      titleButtonRef={title}
      controls={
        <>
          {selected && single && node.data.imageAnalysis && (
            <Button
              className="nodrag absolute right-2 bottom-2 z-10 min-h-8 rounded-control bg-panel px-2"
              onClick={() => workspace('image.reverse', node.id)}
            >
              {node.data.text ? '查看反推结果' : '反推提示词'}
            </Button>
          )}
          <TextNodeToolbar
            node={node}
            writable={writable}
            selected={selected && single}
            onOpen={open}
            onRename={() => title.current?.click()}
          />
          {resizable && (
            <TextResizeHandle
              size={node.size ?? size(node, [])}
              selected={selected && single}
              resizing={!!preview}
              onStart={() => canvas.commands.select(node.id)}
              onPreview={setPreview}
              onCommit={(value) => canvas.commands.resizeText(node.id, value)}
            />
          )}
        </>
      }
    >
      <div
        ref={surface}
        role="textbox"
        aria-label="文本内容"
        aria-readonly="true"
        aria-multiline="true"
        tabIndex={0}
        className={cn(
          'relative h-full cursor-grab overflow-hidden rounded-[calc(var(--radius-content)-1px)] p-4 text-foreground outline-none active:cursor-grabbing',
          textContentClass,
        )}
        style={
          textColor
            ? { backgroundColor: `color-mix(in srgb, ${textColor} 14%, var(--color-surface))` }
            : undefined
        }
        onDoubleClick={(event) => {
          event.stopPropagation()
          open()
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || !['Enter', 'F2'].includes(event.key)) return
          event.preventDefault()
          event.stopPropagation()
          open()
        }}
      >
        {content
          ? renderTextBlock(content)
          : text || (
              <span className="pointer-events-none absolute inset-0 grid place-items-center text-muted-foreground">
                <Icon className="size-12" strokeWidth={1.25} aria-hidden />
              </span>
            )}
      </div>
      {editing && (
        <TextEditor
          node={node}
          formatted={content}
          writable={writable}
          onClose={() => setEditing(false)}
          returnFocus={surface}
        />
      )}
    </CanvasNodeShell>
  )
})
