import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'

export function InlineReferencePreview({
  editor,
  items,
  focus,
}: {
  editor: Editor | null
  items: { id: string; label: string; url?: string; nodeId?: string }[]
  focus?: (id: string) => void
}) {
  const anchor = useRef<HTMLElement | null>(null)
  const [active, setActive] = useState<string | null>(null)
  const current = useRef({ items, focus })
  useLayoutEffect(() => {
    current.current = { items, focus }
  }, [items, focus])
  const lastRect = useRef<DOMRect | null>(null)
  const virtualRef = useMemo(
    () => ({
      current: {
        getBoundingClientRect: () => {
          if (anchor.current) lastRect.current = anchor.current.getBoundingClientRect()
          return lastRect.current ?? new DOMRect()
        },
      },
    }),
    [],
  )
  const item = items.find((candidate) => candidate.id === active)
  useEffect(() => {
    if (!editor) return
    const element = editor.view.dom
    let timer: ReturnType<typeof setTimeout> | undefined
    const chip = (target: EventTarget | null) =>
      target instanceof Element
        ? target.closest<HTMLElement>('[data-type="mention"], [data-type="agentImage"]')
        : null
    const show = (event: Event) => {
      const target = chip(event.target)
      if (!target || anchor.current === target) return
      clearTimeout(timer)
      anchor.current = target
      timer = setTimeout(
        () => setActive(target.dataset.id ?? null),
        event.type === 'focusin' ? 0 : 180,
      )
    }
    const hide = (event: MouseEvent | FocusEvent) => {
      const target = chip(event.target)
      if (!target || target.contains(event.relatedTarget as globalThis.Node | null)) return
      clearTimeout(timer)
      anchor.current = null
      setActive(null)
    }
    const locate = (event: Event) => {
      const target = chip(event.target)
      const found = current.current.items.find((candidate) => candidate.id === target?.dataset.id)
      if (!found?.nodeId || !current.current.focus) return
      event.preventDefault()
      event.stopPropagation()
      current.current.focus(found.nodeId)
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && anchor.current) {
        event.preventDefault()
        event.stopPropagation()
        anchor.current = null
        setActive(null)
        return
      }
      const target = chip(event.target)
      if (!target || event.isComposing || !['Enter', ' '].includes(event.key)) return
      event.preventDefault()
      event.stopPropagation()
      if (current.current.focus) locate(event)
      else {
        anchor.current = target
        setActive(target.dataset.id ?? null)
      }
    }
    const sync = () => {
      if (anchor.current && !anchor.current.isConnected) {
        anchor.current = null
        setActive(null)
      }
    }
    editor.on('update', sync)
    element.addEventListener('pointerover', show)
    element.addEventListener('pointerout', hide)
    element.addEventListener('focusin', show)
    element.addEventListener('focusout', hide)
    element.addEventListener('dblclick', locate)
    element.addEventListener('keydown', key)
    return () => {
      clearTimeout(timer)
      editor.off('update', sync)
      element.removeEventListener('pointerover', show)
      element.removeEventListener('pointerout', hide)
      element.removeEventListener('focusin', show)
      element.removeEventListener('focusout', hide)
      element.removeEventListener('dblclick', locate)
      element.removeEventListener('keydown', key)
    }
  }, [editor])
  return (
    <Popover.Root
      open={!!item}
      onOpenChange={(open) => {
        if (!open) setActive(null)
      }}
    >
      <Popover.Anchor virtualRef={virtualRef} />
      <Popover.Portal>
        <Popover.Content
          side="top"
          sideOffset={10}
          collisionPadding={8}
          updatePositionStrategy="always"
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          className="pointer-events-none! z-[9999] overflow-hidden rounded-[var(--radius-dialog)] border border-border bg-popover p-2 shadow-panel"
          role="tooltip"
        >
          {item?.url ? (
            <img
              src={item.url}
              alt={item.label}
              className="max-h-40 w-48 rounded-lg object-contain"
            />
          ) : (
            <span className="block p-2">{item?.label}</span>
          )}
          {item?.nodeId && focus && (
            <span className="block px-2 py-1 text-sm text-soft">双击定位节点</span>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
