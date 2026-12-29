// Adapted from beui.dev/r/message-scroller.json (MIT). See docs/ui-components.md.
'use client'

import { motion, useReducedMotion } from 'motion/react'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { SPRING_LAYOUT } from '@opengencanvas/ui/lib/beui/ease'
import { cn } from '@opengencanvas/ui/lib/utils'

export interface PreviewRailItem {
  id: string
  label: string
  ariaLabel?: string
  description?: ReactNode
  href?: string
  target?: '_blank' | '_self' | '_parent' | '_top'
  rel?: string
}

export interface PreviewRailProps {
  items: PreviewRailItem[]
  label?: string
  orientation?: 'vertical' | 'horizontal'
  activeId?: string
  defaultActiveId?: string
  onActiveChange?: (id: string) => void
  onItemSelect?: (item: PreviewRailItem) => void
  renderPreview?: (item: PreviewRailItem) => ReactNode
  showPreview?: boolean
  previewSide?: 'before' | 'after'
  highlightActive?: boolean
  itemSize?: number
  children?: ReactNode
  className?: string
  railClassName?: string
  previewClassName?: string
}

function DefaultPreview({ item }: { item: PreviewRailItem }) {
  return (
    <span data-slot="preview-rail-card" className="block">
      <span data-slot="preview-rail-title" className="block truncate text-sm font-medium">
        {item.label}
      </span>
      {item.description ? (
        <span
          data-slot="preview-rail-description"
          className="mt-1 line-clamp-3 text-sm leading-5 text-muted-foreground"
        >
          {item.description}
        </span>
      ) : null}
    </span>
  )
}

export function PreviewRail({
  items,
  label = 'Section navigation',
  orientation = 'vertical',
  activeId,
  defaultActiveId,
  onActiveChange,
  onItemSelect,
  renderPreview,
  showPreview = true,
  previewSide = 'after',
  highlightActive = false,
  itemSize = 24,
  children,
  className,
  railClassName,
  previewClassName,
}: PreviewRailProps) {
  const reduce = useReducedMotion()
  const railRef = useRef<HTMLElement>(null)
  const [internalActiveId, setInternalActiveId] = useState(defaultActiveId ?? items[0]?.id ?? '')
  const [previewId, setPreviewId] = useState<string>()
  const requestedActiveId = activeId ?? internalActiveId
  const selectedId = items.some((item) => item.id === requestedActiveId)
    ? requestedActiveId
    : items[0]?.id
  const isHorizontal = orientation === 'horizontal'
  const previewIndex = items.findIndex((item) => item.id === previewId)

  useLayoutEffect(() => {
    const rail = railRef.current
    const selected = rail?.querySelector<HTMLElement>('[aria-current]')
    if (!rail || !selected || isHorizontal) return
    const viewport = rail.getBoundingClientRect()
    const tick = selected.getBoundingClientRect()
    if (tick.top < viewport.top) rail.scrollTop += tick.top - viewport.top
    else if (tick.bottom > viewport.bottom) rail.scrollTop += tick.bottom - viewport.bottom
  }, [isHorizontal, items.length, selectedId])

  useLayoutEffect(() => {
    if (previewId && !items.some((item) => item.id === previewId)) setPreviewId(undefined)
  }, [items, previewId])

  return (
    <div
      className={cn(
        'relative isolate flex w-full overflow-visible',
        isHorizontal ? 'min-h-64 flex-col items-center justify-center' : 'min-h-80',
        className,
      )}
    >
      {items.length > 0 && (
        <nav
          ref={railRef}
          aria-label={label}
          className={cn(
            'relative z-10 grid shrink-0',
            isHorizontal
              ? 'h-12 w-fit max-w-full auto-cols-max grid-flow-col justify-center self-center'
              : 'w-12 [scrollbar-width:none] [align-content:safe_center] overflow-y-auto overscroll-contain',
            railClassName,
          )}
        >
          {items.map((item, index) => {
            const selected = item.id === selectedId
            const ariaCurrent: 'page' | 'location' | undefined = selected
              ? item.href
                ? 'page'
                : 'location'
              : undefined
            const isPreviewed = item.id === previewId
            const distance =
              previewIndex < 0 ? Number.POSITIVE_INFINITY : Math.abs(index - previewIndex)
            const scale = isPreviewed ? 1 : distance === 1 ? 0.68 : distance === 2 ? 0.44 : 0.25
            const content = (
              <motion.span
                data-slot="preview-rail-tick"
                aria-hidden="true"
                initial={false}
                animate={isHorizontal ? { scaleY: scale } : { scaleX: scale }}
                transition={reduce ? { duration: 0 } : SPRING_LAYOUT}
                className={cn(
                  'block bg-current',
                  isHorizontal ? 'h-12 w-0.5 origin-bottom' : 'h-0.5 w-12 origin-left',
                  isPreviewed
                    ? 'text-foreground'
                    : highlightActive && selected
                      ? 'text-foreground/75'
                      : 'text-muted-foreground/80',
                )}
              />
            )
            const trigger = {
              'data-slot': 'preview-rail-item',
              'aria-label': item.ariaLabel ?? item.label,
              'aria-current': ariaCurrent,
              onClick: () => {
                if (activeId === undefined) setInternalActiveId(item.id)
                onActiveChange?.(item.id)
                onItemSelect?.(item)
              },
              // Escape inside a floating Agent closes the preview before the panel.
              onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
                if (event.key !== 'Escape' || !isPreviewed) return
                event.preventDefault()
                setPreviewId(undefined)
              },
              style: isHorizontal ? { width: itemSize } : { height: itemSize },
              className: cn(
                'flex shrink-0 items-center focus-visible:outline-1 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                isHorizontal ? 'h-12 w-6 items-end justify-center' : 'h-6 w-12',
              ),
            }
            const tick = item.href ? (
              <a
                {...trigger}
                href={item.href}
                target={item.target}
                rel={item.rel ?? (item.target === '_blank' ? 'noreferrer noopener' : undefined)}
              >
                {content}
              </a>
            ) : (
              <button {...trigger} type="button">
                {content}
              </button>
            )
            return (
              <Tooltip
                key={item.id}
                content={
                  showPreview ? (renderPreview?.(item) ?? <DefaultPreview item={item} />) : null
                }
                side={
                  isHorizontal
                    ? previewSide === 'before'
                      ? 'top'
                      : 'bottom'
                    : previewSide === 'before'
                      ? 'left'
                      : 'right'
                }
                open={isPreviewed}
                hoverable={false}
                closeDelay={0}
                onOpenChange={(open) =>
                  setPreviewId((current) =>
                    open ? item.id : current === item.id ? undefined : current,
                  )
                }
                className={previewClassName}
              >
                {tick}
              </Tooltip>
            )
          })}
        </nav>
      )}
      {children ? <div className="min-h-0 min-w-0 flex-1">{children}</div> : null}
    </div>
  )
}
