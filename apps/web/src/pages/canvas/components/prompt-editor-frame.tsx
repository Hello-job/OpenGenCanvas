import { useId, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { IconButton } from '@openmera/ui/components/ui/button'
import * as Dialog from '@openmera/ui/components/ui/dialog'
import { ChevronDown, Clapperboard, Maximize2, X } from 'lucide-react'
import { cn } from '@openmera/ui/lib/utils'
import { motion, useReducedMotion } from 'motion/react'

const editorSurface =
  'rounded-[var(--radius-composer)] border border-border p-2 shadow-panel focus-within:border-border-strong'

type EditorContent = (
  expanded: boolean,
  windowAction?: ReactNode,
  cinemaAction?: ReactNode,
) => ReactNode

function MediaPromptEditor({
  toolbar,
  children,
  windowAction,
  fullscreen = false,
}: {
  toolbar: ReactNode
  children: EditorContent
  windowAction: ReactNode
  fullscreen?: boolean
}) {
  const [showTools, setShowTools] = useState(false)
  const reduceMotion = useReducedMotion()
  const controlsId = useId()
  const expandRef = useRef<HTMLButtonElement>(null)
  const collapseRef = useRef<HTMLButtonElement>(null)
  const moveFocus = useRef(false)

  useLayoutEffect(() => {
    if (moveFocus.current) {
      const toggle = showTools ? collapseRef : expandRef
      toggle.current?.focus({ preventScroll: true })
      moveFocus.current = false
    }
  }, [showTools])

  function renderToggle(close: boolean) {
    return (
      <IconButton
        ref={close ? collapseRef : expandRef}
        className={cn('size-8 text-soft', close && 'h-11 bg-field')}
        aria-label={close ? '收起导演工具箱' : '展开导演工具箱'}
        aria-expanded={showTools}
        aria-controls={controlsId}
        onClick={() => {
          moveFocus.current = true
          setShowTools(!close)
        }}
      >
        {close ? <ChevronDown aria-hidden /> : <Clapperboard aria-hidden />}
      </IconButton>
    )
  }

  return (
    <div className="rounded-composer bg-background">
      <motion.div
        id={controlsId}
        inert={!showTools}
        initial={false}
        animate={{ height: showTools ? 'auto' : 0 }}
        transition={{ duration: reduceMotion ? 0 : 0.22, ease: 'easeOut' }}
        className="overflow-hidden"
      >
        <div className="flex min-w-0 items-center gap-2 p-2">
          {toolbar}
          {renderToggle(true)}
        </div>
      </motion.div>
      <div data-prompt-editor-surface className={cn(editorSurface, 'bg-field')}>
        {children(fullscreen, windowAction, !showTools && renderToggle(false))}
      </div>
    </div>
  )
}

export function PromptEditorFrame({
  label,
  toolbar,
  children,
  ref,
  responsive = false,
}: {
  toolbar?: ReactNode
  label: string
  children: EditorContent
  ref?: Ref<HTMLElement>
  responsive?: boolean
}) {
  const expand = (
    <Dialog.Trigger asChild>
      <IconButton className="size-8 shrink-0 text-soft" title="展开编辑" aria-label="展开编辑">
        <Maximize2 size={14} />
      </IconButton>
    </Dialog.Trigger>
  )
  const close = (
    <Dialog.Close asChild>
      <IconButton className="size-8 shrink-0" aria-label="关闭">
        <X size={14} />
      </IconButton>
    </Dialog.Close>
  )
  const toolbarRow = 'mb-1 flex justify-end'
  return (
    <section
      ref={ref}
      className={cn(
        'nodrag nowheel relative',
        !toolbar && cn(editorSurface, 'bg-surface'),
        responsive ? 'w-[min(660px,calc(100vw-24px))]' : 'w-[660px]',
      )}
      aria-label={label}
      data-canvas-controls={toolbar ? '' : undefined}
      onPointerDown={toolbar ? (event) => event.stopPropagation() : undefined}
      onPointerUp={toolbar ? (event) => event.stopPropagation() : undefined}
      onPointerCancel={toolbar ? (event) => event.stopPropagation() : undefined}
    >
      <Dialog.Root>
        {toolbar ? (
          <MediaPromptEditor toolbar={toolbar} windowAction={expand}>
            {children}
          </MediaPromptEditor>
        ) : (
          <>
            <div className={toolbarRow}>{expand}</div>
            {children(false)}
          </>
        )}
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[80] bg-[#0009]" />
          <Dialog.Content
            className={cn(
              'fixed top-1/2 left-1/2 z-[81] w-[min(800px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2',
              !toolbar && 'rounded-[var(--radius-dialog)] border border-border bg-popover p-4',
            )}
            aria-describedby={undefined}
          >
            <Dialog.Title className="sr-only">编辑提示词</Dialog.Title>
            {toolbar ? (
              <MediaPromptEditor toolbar={toolbar} windowAction={close} fullscreen>
                {children}
              </MediaPromptEditor>
            ) : (
              <>
                <div className={toolbarRow}>{close}</div>
                {children(true)}
              </>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  )
}
