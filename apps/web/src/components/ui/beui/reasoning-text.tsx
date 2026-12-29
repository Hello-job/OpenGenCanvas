// Adapted from beui.dev/r/reasoning-text.json (MIT). See docs/ui-components.md.
'use client'

import { useId } from 'react'
import {
  TEXT_SHIMMER_CLASS_NAME,
  TEXT_SHIMMER_KEYFRAMES,
  textShimmerStyle,
} from '@/lib/beui/text-shimmer'
import { cn } from '@opengencanvas/ui/lib/utils'

/** Beui's single-phrase shimmer, driven by the real run phase. */
export function ReasoningText({ text, className }: { text: string; className?: string }) {
  const statusId = useId()
  return (
    <>
      <style>{TEXT_SHIMMER_KEYFRAMES}</style>
      <span
        role="status"
        aria-live="polite"
        aria-labelledby={statusId}
        data-slot="agent-loading-state"
        className={cn('inline-grid min-h-8 items-center text-sm font-medium', className)}
      >
        <span
          aria-hidden="true"
          className={cn('inline-block whitespace-nowrap', TEXT_SHIMMER_CLASS_NAME)}
          style={textShimmerStyle(2.2)}
        >
          {text}
        </span>
        <span id={statusId} className="sr-only">
          {text}
        </span>
      </span>
    </>
  )
}
