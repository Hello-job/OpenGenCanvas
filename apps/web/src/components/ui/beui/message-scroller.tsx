// Adapted from beui.dev/r/message-scroller.json (MIT). See docs/ui-components.md.
'use client'
// beui.dev/components/agents/message-scroller

import { useReducedMotion } from 'motion/react'
import {
  type ComponentPropsWithRef,
  type Ref,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { PreviewRail, type PreviewRailItem } from '@/components/ui/beui/preview-rail'
import { cn } from '@opengencanvas/ui/lib/utils'

const PREVIEW_TITLE_LENGTH = 56
const PREVIEW_DESCRIPTION_LENGTH = 88

function truncateMessageText(text: string, limit: number) {
  if (text.length <= limit) return text
  const excerpt = text.slice(0, limit)
  const boundary = excerpt.lastIndexOf(' ')
  return `${excerpt.slice(0, boundary > limit * 0.65 ? boundary : limit).trim()}…`
}

function getMessageText(message: HTMLElement | null | undefined) {
  if (!message) return ''
  const surface =
    message.querySelector<HTMLElement>('[data-slot="message-bubble-content"]') ??
    message.querySelector<HTMLElement>('[data-slot="message-content"]') ??
    message
  return (surface.textContent ?? '').replace(/\s+/g, ' ').trim()
}

function getMessagePreview(
  message: HTMLElement | null,
  assistantResponse: HTMLElement | undefined,
  fallback: string,
) {
  const text = getMessageText(message)
  const reply = getMessageText(assistantResponse)

  if (text.length <= PREVIEW_TITLE_LENGTH) {
    return {
      label: text || fallback,
      description: reply ? truncateMessageText(reply, PREVIEW_DESCRIPTION_LENGTH) : undefined,
    }
  }

  const titleExcerpt = text.slice(0, PREVIEW_TITLE_LENGTH)
  const titleBoundary = titleExcerpt.lastIndexOf(' ')
  const titleEnd =
    titleBoundary > PREVIEW_TITLE_LENGTH * 0.65 ? titleBoundary : PREVIEW_TITLE_LENGTH
  const label = `${text.slice(0, titleEnd).trim()}…`
  const responseText = reply || text.slice(titleEnd).trim()
  return {
    label,
    description: responseText
      ? truncateMessageText(responseText, PREVIEW_DESCRIPTION_LENGTH)
      : undefined,
  }
}

export interface MessageScrollerProps extends ComponentPropsWithRef<'div'> {
  /** Keep streamed output pinned while the reader remains near the end. */
  followOutput?: boolean
  /** Distance from the end that still counts as following the output. */
  followThreshold?: number
  /** Smoothly follow growing content. */
  smooth?: boolean
  /** Reports when the reader leaves or returns to the live edge. */
  onFollowChange?: (following: boolean) => void
  /** Accessible label for the scrollable transcript. */
  label?: string
  /** Marks the transcript as waiting for more streamed content. */
  busy?: boolean
  /** Adds a compact rail for navigating between rendered Message rows. */
  navigation?: 'rail'
  /** Accessible label for the optional message navigation rail. */
  navigationLabel?: string
  viewportClassName?: string
  contentClassName?: string
  railClassName?: string
  viewportRef?: Ref<HTMLElement>
  viewportProps?: Omit<ComponentPropsWithRef<'section'>, 'children' | 'className' | 'ref'>
  contentProps?: Omit<ComponentPropsWithRef<'div'>, 'children' | 'className' | 'ref'>
}

export function MessageScroller({
  followOutput = true,
  followThreshold = 56,
  smooth = true,
  onFollowChange,
  label = 'Conversation',
  busy,
  navigation,
  navigationLabel = 'Message navigation',
  viewportClassName,
  contentClassName,
  railClassName,
  viewportRef: externalViewportRef,
  viewportProps,
  contentProps,
  className,
  children,
  ...props
}: MessageScrollerProps) {
  const reduce = useReducedMotion() ?? false
  const viewportRef = useRef<HTMLElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const followingRef = useRef(followOutput)
  const programmaticScrollRef = useRef(false)
  const scrollTimerRef = useRef<number | undefined>(undefined)
  const frameRef = useRef<number | undefined>(undefined)
  const railFrameRef = useRef<number | undefined>(undefined)
  const railIdRef = useRef(new WeakMap<HTMLElement, string>())
  const railIdCounterRef = useRef(0)
  const railTargetsRef = useRef(new Map<string, HTMLElement>())
  const [railItems, setRailItems] = useState<PreviewRailItem[]>([])
  const [activeRailId, setActiveRailId] = useState('')
  const [railOverflowing, setRailOverflowing] = useState(false)
  const {
    onScroll: onViewportScroll,
    onWheel: onViewportWheel,
    onTouchStart: onViewportTouchStart,
    onKeyDown: onViewportKeyDown,
    ...restViewportProps
  } = viewportProps ?? {}

  const setViewportRef = useCallback(
    (node: HTMLElement | null) => {
      viewportRef.current = node
      if (typeof externalViewportRef === 'function') {
        externalViewportRef(node)
      } else if (externalViewportRef) {
        // oxlint-disable-next-line react/immutability -- Forwarding an object ref follows React's mutable ref assignment contract.
        externalViewportRef.current = node
      }
    },
    [externalViewportRef],
  )

  const setFollowing = useCallback(
    (next: boolean) => {
      if (followingRef.current === next) return
      followingRef.current = next
      onFollowChange?.(next)
    },
    [onFollowChange],
  )

  const updateActiveRailItem = useCallback(() => {
    if (navigation !== 'rail') return
    const viewport = viewportRef.current
    const targets = [...railTargetsRef.current.entries()]
    if (!viewport || targets.length === 0) return

    const viewportRect = viewport.getBoundingClientRect()
    if (viewport.scrollTop <= followThreshold) {
      const firstId = targets[0]?.[0] ?? ''
      setActiveRailId((current) => (current === firstId ? current : firstId))
      return
    }

    const distanceFromEnd = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight
    if (distanceFromEnd <= followThreshold) {
      const lastId = targets.at(-1)?.[0] ?? ''
      setActiveRailId((current) => (current === lastId ? current : lastId))
      return
    }

    const isTurn = targets[0]?.[1].dataset.slot === 'message-turn'
    const readingY = viewportRect.top + (isTurn ? 16 : viewportRect.height / 2)
    let nearestId = targets[0]?.[0] ?? ''
    let nearestDistance = Number.POSITIVE_INFINITY

    for (const [id, element] of targets) {
      const rect = element.getBoundingClientRect()
      const distance = Math.max(rect.top - readingY, readingY - rect.bottom, 0)
      if (distance < nearestDistance) {
        nearestDistance = distance
        nearestId = id
      }
    }

    setActiveRailId((current) => (current === nearestId ? current : nearestId))
  }, [followThreshold, navigation])

  const syncRailItems = useCallback(() => {
    if (navigation !== 'rail') return
    const content = contentRef.current
    const viewport = viewportRef.current
    if (!content || !viewport) return

    const turns = Array.from(content.querySelectorAll<HTMLElement>('[data-slot="message-turn"]'))
    const rows = turns.length
      ? turns
      : Array.from(content.querySelectorAll<HTMLElement>('[data-slot="message"]'))
    const targets = new Map<string, HTMLElement>()
    const nextItems = rows.map((row, index) => {
      let id = railIdRef.current.get(row)
      if (!id) {
        railIdCounterRef.current += 1
        id = `message-rail-${railIdCounterRef.current}`
        railIdRef.current.set(row, id)
      }
      targets.set(id, row)
      const turn = turns.length ? row.getAttribute('aria-label') : null
      const label = turn ?? `第 ${index + 1} 条消息`
      const message = turns.length ? row.querySelector<HTMLElement>('[data-from="user"]') : row
      const assistantResponse = turns.length
        ? Array.from(row.querySelectorAll<HTMLElement>('[data-from="assistant"]')).at(-1)
        : row.dataset.from === 'user' && rows[index + 1]?.dataset.from === 'assistant'
          ? rows[index + 1]
          : undefined
      const preview = getMessagePreview(message, assistantResponse, label)

      return {
        id,
        label: preview.label,
        description: preview.description,
        ariaLabel: `跳到${label}`,
      }
    })

    railTargetsRef.current = targets
    setRailItems((current) => {
      const unchanged =
        current.length === nextItems.length &&
        current.every(
          (item, index) =>
            item.id === nextItems[index]?.id &&
            item.label === nextItems[index]?.label &&
            item.description === nextItems[index]?.description &&
            item.ariaLabel === nextItems[index]?.ariaLabel,
        )
      return unchanged ? current : nextItems
    })
    setRailOverflowing(viewport.scrollHeight > viewport.clientHeight + 1 && nextItems.length > 0)
  }, [navigation])

  const scheduleRailSync = useCallback(() => {
    if (navigation !== 'rail') return
    if (railFrameRef.current) cancelAnimationFrame(railFrameRef.current)
    railFrameRef.current = requestAnimationFrame(() => {
      syncRailItems()
      updateActiveRailItem()
    })
  }, [navigation, syncRailItems, updateActiveRailItem])

  const scrollToEnd = useCallback((behavior: ScrollBehavior) => {
    const viewport = viewportRef.current
    if (!viewport) return

    programmaticScrollRef.current = true
    if (typeof viewport.scrollTo === 'function') {
      viewport.scrollTo({ top: viewport.scrollHeight, behavior })
    } else {
      viewport.scrollTop = viewport.scrollHeight
    }
    if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current)
    scrollTimerRef.current = window.setTimeout(
      () => {
        programmaticScrollRef.current = false
      },
      behavior === 'smooth' ? 320 : 0,
    )
  }, [])

  const handleScroll = useCallback(() => {
    const viewport = viewportRef.current
    if (!viewport || programmaticScrollRef.current) return

    const distance = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight
    setFollowing(distance <= followThreshold)
    updateActiveRailItem()
  }, [followThreshold, setFollowing, updateActiveRailItem])

  const leaveLiveEdge = useCallback(() => {
    programmaticScrollRef.current = false
  }, [])

  useLayoutEffect(() => {
    followingRef.current = followOutput
    if (!followOutput) return

    frameRef.current = requestAnimationFrame(() => scrollToEnd('auto'))
    return () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current)
    }
  }, [followOutput, scrollToEnd])

  useEffect(() => {
    const content = contentRef.current
    if (!content || typeof ResizeObserver === 'undefined') return

    const observer = new ResizeObserver(() => {
      scheduleRailSync()
      if (!followOutput || !followingRef.current) return
      scrollToEnd(reduce || !smooth ? 'auto' : 'smooth')
    })
    observer.observe(content)

    return () => observer.disconnect()
  }, [followOutput, reduce, scheduleRailSync, scrollToEnd, smooth])

  useEffect(() => {
    if (navigation !== 'rail') {
      railTargetsRef.current.clear()
      setRailItems([])
      setRailOverflowing(false)
      return
    }

    const content = contentRef.current
    const viewport = viewportRef.current
    if (!content || !viewport) return

    scheduleRailSync()
    const mutationObserver =
      typeof MutationObserver === 'undefined' ? null : new MutationObserver(scheduleRailSync)
    mutationObserver?.observe(content, {
      childList: true,
      characterData: true,
      subtree: true,
    })

    const resizeObserver =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleRailSync)
    resizeObserver?.observe(content)
    resizeObserver?.observe(viewport)

    return () => {
      mutationObserver?.disconnect()
      resizeObserver?.disconnect()
    }
  }, [navigation, scheduleRailSync])

  useEffect(
    () => () => {
      if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current)
      if (frameRef.current) cancelAnimationFrame(frameRef.current)
      if (railFrameRef.current) cancelAnimationFrame(railFrameRef.current)
    },
    [],
  )

  const scrollToRailItem = useCallback(
    (item: PreviewRailItem) => {
      const viewport = viewportRef.current
      const target = railTargetsRef.current.get(item.id)
      if (!viewport || !target) return

      const isTurn = target.dataset.slot === 'message-turn'
      const lastItem = !isTurn && railItems.at(-1)?.id === item.id
      setActiveRailId(item.id)
      if (lastItem) {
        setFollowing(true)
        scrollToEnd(reduce || !smooth ? 'auto' : 'smooth')
        return
      }

      setFollowing(false)
      programmaticScrollRef.current = true
      const viewportRect = viewport.getBoundingClientRect()
      const targetRect = target.getBoundingClientRect()
      const offset = isTurn ? 8 : (viewport.clientHeight - targetRect.height) / 2
      const top = viewport.scrollTop + targetRect.top - viewportRect.top - offset
      const behavior = reduce || !smooth ? 'auto' : 'smooth'

      if (typeof viewport.scrollTo === 'function') {
        viewport.scrollTo({ top, behavior })
      } else {
        viewport.scrollTop = top
      }
      if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current)
      scrollTimerRef.current = window.setTimeout(
        () => {
          programmaticScrollRef.current = false
        },
        behavior === 'smooth' ? 320 : 0,
      )
    },
    [railItems, reduce, scrollToEnd, setFollowing, smooth],
  )

  const viewport = (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- The focusable transcript handles reading keys and touch/scroll without becoming an interactive widget.
    <section
      ref={setViewportRef}
      aria-label={label}
      {...restViewportProps}
      onScroll={(event) => {
        handleScroll()
        onViewportScroll?.(event)
      }}
      onWheel={(event) => {
        leaveLiveEdge()
        onViewportWheel?.(event)
      }}
      onTouchStart={(event) => {
        leaveLiveEdge()
        onViewportTouchStart?.(event)
      }}
      onKeyDown={(event) => {
        if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) {
          leaveLiveEdge()
        }
        onViewportKeyDown?.(event)
      }}
      className={cn(
        'h-full overflow-y-auto overscroll-contain outline-none [overflow-anchor:none] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
        railOverflowing
          ? '[scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden'
          : '[scrollbar-gutter:stable]',
        viewportClassName,
        railOverflowing && 'pr-12 sm:pr-12',
      )}
    >
      <div
        ref={contentRef}
        role="log"
        aria-live="polite"
        aria-relevant="additions text"
        aria-busy={busy}
        className={contentClassName}
        {...contentProps}
      >
        {children}
      </div>
    </section>
  )

  return (
    <div data-slot="message-scroller" className={cn('min-h-0', className)} {...props}>
      {navigation === 'rail' ? (
        <PreviewRail
          items={railOverflowing ? railItems : []}
          label={navigationLabel}
          activeId={activeRailId}
          onItemSelect={scrollToRailItem}
          previewSide="before"
          highlightActive
          itemSize={12}
          className="h-full min-h-0 overflow-hidden"
          previewClassName="w-72 max-w-[calc(100vw-4.5rem)] rounded-[var(--radius-content)] px-3 py-2.5"
          railClassName={cn(
            'absolute inset-y-2 right-1 w-10 px-1 [&_[data-slot=preview-rail-item]]:w-8 [&_[data-slot=preview-rail-item]]:justify-end [&_[data-slot=preview-rail-tick]]:w-6 [&_[data-slot=preview-rail-tick]]:origin-right',
            '[@media(any-pointer:coarse)]:[&_[data-slot=preview-rail-item]]:min-h-8',
            railClassName,
          )}
        >
          {viewport}
        </PreviewRail>
      ) : (
        viewport
      )}
    </div>
  )
}
