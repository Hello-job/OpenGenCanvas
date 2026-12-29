import type { ReactNode } from 'react'

const tones = {
  success: 'before:bg-admin-chart',
  warning: 'before:bg-warning text-warning',
  error: 'before:bg-error text-error',
  info: 'before:bg-admin-info',
  neutral: 'before:bg-border-strong',
  accent: 'before:bg-admin-chart text-admin-emphasis',
}

export function StatusBadge({ tone, children }: { tone: keyof typeof tones; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-2 whitespace-nowrap before:size-2 before:shrink-0 before:rounded-full ${tones[tone]}`}
    >
      {children}
    </span>
  )
}
