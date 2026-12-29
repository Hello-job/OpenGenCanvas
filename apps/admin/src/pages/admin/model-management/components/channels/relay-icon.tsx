import { ProviderIcon } from '@/components/icons/provider-icon'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { RelayPlugin } from '../../services/relay-plugins'

type Props = {
  plugin?: RelayPlugin
  name: string
  className?: string
}

export function RelayIcon({ plugin, name, className }: Props) {
  const classes = cn('size-7 shrink-0 rounded-control', className)
  if (plugin?.builtin)
    return (
      <ProviderIcon
        provider={plugin.id}
        className={cn(classes, plugin.id === 'siliconflow' && 'bg-white p-0.5')}
      />
    )
  if (plugin?.logoPng)
    return (
      <img
        src={`data:image/png;base64,${plugin.logoPng}`}
        alt=""
        aria-hidden
        className={cn(classes, 'bg-white object-contain')}
      />
    )
  return (
    <span
      aria-hidden
      className={cn(classes, 'grid place-items-center bg-muted text-sm font-semibold text-soft')}
    >
      {Array.from(name)[0]?.toUpperCase()}
    </span>
  )
}
