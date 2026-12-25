import { useId, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { IconButton } from '@openmera/ui/components/ui/button'
import * as Dialog from '@openmera/ui/components/ui/dialog'
import { ChevronDown, Clapperboard, Maximize2, X } from 'lucide-react'
import { cn } from '@openmera/ui/lib/utils'
import { motion, useReducedMotion } from 'motion/react'
import { VideoToolbarLight, VideoToolbarToggleIcon } from './cinema-kit/video/toolbar-art'

const editorSurface =
  'flex min-w-0 flex-col gap-3 rounded-[var(--radius-content)] border border-contrast/10 bg-canvas-prompt p-3 text-sm shadow-panel focus-within:border-border-strong'

type EditorContent = (
  expanded: boolean,
  windowAction?: ReactNode,
  cinemaAction?: ReactNode,
  showTools?: boolean,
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
  const promptToggleRef = useRef<HTMLButtonElement>(null)
  const toolbarToggleRef = useRef<HTMLButtonElement>(null)
  const moveFocus = useRef(false)

  useLayoutEffect(() => {
    if (moveFocus.current) {
      const toggle = showTools && !video ? toolbarToggleRef : promptToggleRef
      toggle.current?.focus({ preventScroll: true })
      moveFocus.current = false
    }
  }, [showTools, video])

  function renderToggle(close: boolean) {
    return (
      <IconButton
        ref={close && !video ? toolbarToggleRef : promptToggleRef}
        className={cn(
          video
            ? 'video-toolbar-toggle relative h-6 w-[34px] px-[3px] py-px before:absolute before:-inset-1 [&_svg]:size-full'
            : 'size-8 text-soft',
          close && (video ? 'bg-contrast/10 text-foreground' : 'h-11 bg-field'),
        )}
        aria-label={close ? '收起导演工具箱' : '展开导演工具箱'}
        aria-expanded={showTools}
        aria-controls={controlsId}
        onClick={() => {
          moveFocus.current = true
          setShowTools(!close)
        }}
      >
        {video ? (
          <VideoToolbarToggleIcon />
        ) : close ? (
          <ChevronDown aria-hidden />
        ) : (
          <Clapperboard aria-hidden />
        )}
      </IconButton>
    )
  }

  return (
    <div
      className={cn(
        video
          ? 'overflow-y-auto overscroll-contain rounded-dialog bg-surface-raised pb-1'
          : 'rounded-[var(--radius-content)] bg-background',
        video && (fullscreen ? 'max-h-[calc(100dvh-32px)]' : 'max-h-[calc(100dvh-156px)]'),
      )}
    >
      <motion.div
        id={controlsId}
        inert={!showTools}
        initial={false}
        animate={{ height: showTools ? 'auto' : 0 }}
        transition={{
          duration: reduceMotion ? 0 : video ? 0.21 : 0.22,
          ease: video ? [0.21, 0.86, 0.29, 1] : 'easeOut',
        }}
        className={cn('overflow-hidden', video && 'relative isolate')}
      >
        {video && <VideoToolbarLight open={showTools} />}
        <div className="flex min-w-0 items-center gap-2 p-2">
          {toolbar}
          {!video && renderToggle(true)}
        </div>
      </motion.div>
      <div data-prompt-editor-surface className={cn(editorSurface, video && 'mx-1')}>
        {children(
          fullscreen,
          windowAction,
          video ? renderToggle(showTools) : !showTools && renderToggle(false),
          showTools,
        )}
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
