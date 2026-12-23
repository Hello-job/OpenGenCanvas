import './motion.css'
// Adapted from Beautiful UI streaming-text.tsx (MIT, Shane Levine, 2026).
// Source registry and controlled-state adaptations: docs/beautifului-agent-port.md.
import type { ReactNode } from 'react'
export function StreamingText({
  children,
  streaming,
  followUps,
  disabled,
  onFollowUp,
}: {
  children: ReactNode
  streaming: boolean
  followUps: string[]
  disabled: boolean
  onFollowUp: (text: string) => void
}) {
  return (
    <div className="beautiful-agent w-full min-w-0" data-slot="agent-response">
      <div className="text-sm leading-6 wrap-anywhere">{children}</div>
      {!streaming && !!followUps.length && (
        <div role="group" aria-label="后续操作" className="mt-2.5">
          <div className="mt-0.5 flex flex-col">
            {followUps.map((text) => (
              <button
                key={text}
                type="button"
                disabled={disabled}
                aria-label={`填入指令：${text}`}
                onClick={() => onFollowUp(text)}
                className="-mx-1.5 flex min-h-10 items-center gap-2 rounded-[7px] border-b border-line px-1.5 py-1.5 text-left text-sm text-foreground transition-colors duration-100 hover:bg-muted"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="var(--ink-3)"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="shrink-0"
                >
                  <path d="M9 10l-5 5 5 5" />
                  <path d="M20 4v7a4 4 0 0 1-4 4H4" />
                </svg>
                {text}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
