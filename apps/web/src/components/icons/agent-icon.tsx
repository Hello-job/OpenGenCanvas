import { MessageCircleQuestionMark, ShieldCheck, type LucideProps } from 'lucide-react'
import { ModelIcon, SkillIcon } from '@opengencanvas/ui/components/icons/product-icons'
import { cn } from '@opengencanvas/ui/lib/utils'

const icons = {
  model: ModelIcon,
  skill: SkillIcon,
  automatic: ShieldCheck,
  manual: MessageCircleQuestionMark,
}

export function AgentIcon({
  name,
  className,
  ...props
}: LucideProps & { name: keyof typeof icons }) {
  const Icon = icons[name]
  return <Icon aria-hidden="true" className={cn('size-3.5 shrink-0', className)} {...props} />
}
