import { Hand, ShieldCheck, type LucideProps } from 'lucide-react'
import { ModelIcon, SkillIcon } from '@openmera/ui/components/icons/product-icons'
import { cn } from '@openmera/ui/lib/utils'

const icons = { model: ModelIcon, skill: SkillIcon, automatic: ShieldCheck, manual: Hand }

export function AgentIcon({
  name,
  className,
  ...props
}: LucideProps & { name: keyof typeof icons }) {
  const Icon = icons[name]
  return <Icon aria-hidden="true" className={cn('size-3.5 shrink-0', className)} {...props} />
}
