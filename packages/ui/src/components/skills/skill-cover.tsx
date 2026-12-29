import { useState } from 'react'
import { Image } from 'lucide-react'
import { cn } from '@opengencanvas/ui/lib/utils'

export function SkillCover({
  url,
  name,
  className,
}: {
  url?: string
  name: string
  className?: string
}) {
  const [failed, setFailed] = useState('')
  const src = url?.startsWith('/skill-covers/') ? `${import.meta.env.BASE_URL}${url.slice(1)}` : url
  return (
    <div className={cn('aspect-video overflow-hidden bg-surface-raised', className)}>
      {src && failed !== src ? (
        <img
          src={src}
          alt={`${name}预览`}
          className="size-full object-cover"
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailed(src)}
        />
      ) : (
        <div className="flex size-full items-center justify-center text-muted-foreground">
          <Image className="size-12" aria-hidden />
        </div>
      )}
    </div>
  )
}
