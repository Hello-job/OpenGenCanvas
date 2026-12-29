import { HardDrive, Plug } from 'lucide-react'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import { cn } from '@opengencanvas/ui/lib/utils'

const sources: Record<string, string> = {
  apimart: '/provider-icons/apimart.png',
  dmxapi: '/provider-icons/dmxapi.png',
  openrouter: '/provider-icons/openrouter.png',
  siliconflow: '/provider-icons/siliconflow.png',
  metaso: '/provider-icons/metaso.png',
  oss: '/provider-icons/alibabacloud.svg',
  cos: '/provider-icons/tencentcloud.svg',
  volcengine: '/provider-icons/volcengine.svg',
}

export function ProviderIcon({ provider, className }: { provider?: string; className?: string }) {
  if (provider === 'minimax' || provider === 'vidu' || provider === 'gemini')
    return <ModelIcon model={{ icon: provider }} className={className} />

  const source = provider && sources[provider]
  const classes = cn('size-3.5 shrink-0', className)
  if (source)
    return (
      <img
        src={`${import.meta.env.BASE_URL}${source.slice(1)}`}
        alt=""
        aria-hidden="true"
        className={cn(classes, 'object-contain')}
      />
    )
  const Icon = provider === 'local' ? HardDrive : Plug
  return <Icon aria-hidden="true" className={classes} />
}
