import {
  AudioIcon,
  VideoIcon,
  ModelIcon as GenericModelIcon,
  ImageIcon,
} from '@openmera/ui/components/icons/product-icons'
import { modelIconSource, type ModelIconIdentity } from '@openmera/client/lib/models/icons'
import { cn } from '@openmera/ui/lib/utils'

export function ModelIcon({ model, className }: { model?: ModelIconIdentity; className?: string }) {
  const source = model && modelIconSource(model)
  const classes = cn('size-3.5 shrink-0', className)
  if (source)
    return <img src={source} alt="" aria-hidden className={cn(classes, 'object-contain')} />
  const Icon =
    model?.kind === 'image'
      ? ImageIcon
      : model?.kind === 'video'
        ? VideoIcon
        : model?.kind === 'audio'
          ? AudioIcon
          : GenericModelIcon
  return <Icon aria-hidden className={classes} />
}
