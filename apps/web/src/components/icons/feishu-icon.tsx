import { cn } from '@opengencanvas/ui/lib/utils'

export function FeishuIcon({ className }: { className?: string }) {
  return (
    <img
      src="/integration-icons/feishu.svg"
      width={16}
      height={16}
      alt=""
      aria-hidden="true"
      className={cn('size-3.5 shrink-0', className)}
    />
  )
}
