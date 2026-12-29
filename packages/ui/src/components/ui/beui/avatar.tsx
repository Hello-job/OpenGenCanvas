// Adapted from https://beui.dev/components/motion/avatar-group (MIT), Avatar only.
import { useState, type ComponentPropsWithRef } from 'react'
import { cn } from '@opengencanvas/ui/lib/utils'

export interface AvatarProps extends Omit<ComponentPropsWithRef<'span'>, 'children'> {
  name: string
  src?: string
}

function initials(name: string) {
  const parts = name.split('@')[0].trim().split(/\s+/).filter(Boolean)
  const letters =
    parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? '?').slice(0, 2)
  return letters.toUpperCase()
}

export function Avatar({ name, src, className, ...props }: AvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string>()
  const showImage = src && failedSrc !== src

  return (
    <span
      role="img"
      aria-label={name}
      {...props}
      className={cn(
        'relative inline-flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface text-sm font-medium text-soft select-none',
        className,
      )}
    >
      {showImage ? (
        <img
          src={src}
          alt=""
          width={128}
          height={128}
          decoding="async"
          draggable={false}
          onError={() => setFailedSrc(src)}
          className="size-full object-cover"
        />
      ) : (
        <span aria-hidden="true">{initials(name)}</span>
      )}
    </span>
  )
}
