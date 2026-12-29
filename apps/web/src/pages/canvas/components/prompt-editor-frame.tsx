import { useId, useState, type ReactNode, type Ref } from 'react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Maximize2, X } from 'lucide-react'
import { cn } from '@opengencanvas/ui/lib/utils'
import { motion, useReducedMotion } from 'motion/react'
import { CinemaToolbarToggleIcon } from './cinema-kit/toolbar-toggle-icon'

const editorSurface =
  'flex min-w-0 flex-col gap-3 rounded-[var(--radius-content)] border border-contrast/10 bg-canvas-prompt p-3 text-sm shadow-panel focus-within:border-border-strong'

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
  video = false,
}: {
  toolbar: ReactNode
  children: EditorContent
  windowAction: ReactNode
  fullscreen?: boolean
  video?: boolean
}) {
  const [showTools, setShowTools] = useState(video)
  const reduceMotion = useReducedMotion()
  const controlsId = useId()
  const toggle = (
    <IconButton
      className="cinema-toolbar-toggle relative h-6 w-[34px] px-[3px] py-px before:absolute before:-inset-1 aria-expanded:bg-contrast/10 [&_svg]:size-full"
      aria-label={showTools ? '收起导演工具箱' : '展开导演工具箱'}
      aria-expanded={showTools}
      aria-controls={controlsId}
      onClick={(event) => {
        event.currentTarget.focus({ preventScroll: true })
        setShowTools((open) => !open)
      }}
    >
      <CinemaToolbarToggleIcon />
    </IconButton>
  )

  return (
    <div
      className={cn(
        'bg-surface-raised',
        video
          ? 'overflow-y-auto overscroll-contain rounded-dialog pb-1'
          : 'rounded-[var(--radius-content)]',
        video && (fullscreen ? 'max-h-[calc(100dvh-32px)]' : 'max-h-[calc(100dvh-156px)]'),
      )}
    >
      <motion.div
        id={controlsId}
        inert={!showTools}
        initial={false}
        animate={{ height: showTools ? 'auto' : 0 }}
        transition={{ duration: reduceMotion ? 0 : 0.21, ease: [0.21, 0.86, 0.29, 1] }}
        className="overflow-hidden"
      >
        <div className="flex min-w-0 items-center gap-2 p-2">{toolbar}</div>
      </motion.div>
      <div data-prompt-editor-surface className={cn(editorSurface, video && 'mx-1')}>
        {children(fullscreen, windowAction, toggle)}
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
  video = false,
}: {
  toolbar?: ReactNode
  label: string
  children: EditorContent
  ref?: Ref<HTMLElement>
  responsive?: boolean
  video?: boolean
}) {
  const expand = (
    <Dialog.Trigger asChild>
      <IconButton
        className={cn('size-8 shrink-0 text-soft', video && 'size-6')}
        title="展开编辑"
        aria-label="展开编辑"
      >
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
  const toolbarRow = 'absolute right-3 top-3 z-10 flex justify-end'
  return (
    <section
      ref={ref}
      className={cn(
        'nodrag nowheel nopan relative',
        !toolbar && editorSurface,
        responsive ? 'w-[min(660px,calc(100vw-24px))]' : 'w-[660px]',
      )}
      aria-label={label}
      data-canvas-controls={toolbar ? '' : undefined}
      onPointerDown={toolbar ? (event) => event.stopPropagation() : undefined}
      // The sortable sensors listen on document for real releases. Only
      // intercept the synthetic keyboard events emitted by Motion buttons.
      onPointerUp={(event) => {
        if (toolbar && !event.pointerType) event.stopPropagation()
      }}
      onPointerCancel={(event) => {
        if (toolbar && !event.pointerType) event.stopPropagation()
      }}
    >
      <Dialog.Root>
        {toolbar ? (
          <MediaPromptEditor video={video} toolbar={toolbar} windowAction={expand}>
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
              !video &&
                'max-h-[calc(100dvh-32px)] overflow-y-auto overscroll-contain rounded-[var(--radius-content)]',
              !toolbar && editorSurface,
            )}
            aria-describedby={undefined}
          >
            <Dialog.Title className="sr-only">编辑提示词</Dialog.Title>
            {toolbar ? (
              <MediaPromptEditor video={video} toolbar={toolbar} windowAction={close} fullscreen>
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
