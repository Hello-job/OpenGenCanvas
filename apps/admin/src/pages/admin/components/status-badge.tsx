import type { ReactNode } from 'react'

const tones = {
  success: 'bg-admin-mint text-admin-success',
  warning: 'bg-admin-cream text-warning',
  error: 'bg-admin-blush text-error',
  info: 'bg-admin-ice text-admin-info',
  neutral: 'bg-muted text-soft',
  accent: 'bg-admin-tint text-admin-emphasis',
}

export function StatusBadge({ tone, children }: { tone: keyof typeof tones; children: ReactNode }) {
  return (
    <span
      className={`inline-flex min-h-[23px] items-center gap-1.5 rounded-full px-2 text-[11px] font-medium whitespace-nowrap before:size-1.5 before:rounded-full before:bg-current ${tones[tone]}`}
    >
      {children}
    </span>
  )
}
