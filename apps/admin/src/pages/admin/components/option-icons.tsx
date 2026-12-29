import {
  CircleCheck,
  CircleDashed,
  Clapperboard,
  Drama,
  ListFilter,
  Package,
  Plug,
  Shapes,
  ShieldCheck,
  ShoppingBag,
  UserRound,
  Film,
} from 'lucide-react'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import { ProviderIcon } from '@/components/icons/provider-icon'

export function providerOptionIcon(value: string) {
  return <ProviderIcon provider={value} />
}

export function compatibilityOptionIcon(value: string) {
  const family = {
    'openai-chat-v1': 'openai',
    'deepseek-chat-v1': 'deepseek',
    'gemini-native-v1': 'gemini',
  }[value]
  return family ? <ModelIcon model={{ icon: family }} /> : <Plug aria-hidden="true" />
}

export function statusOptionIcon(value: string) {
  const Icon = value === 'enabled' ? CircleCheck : value === 'disabled' ? CircleDashed : ListFilter
  return <Icon aria-hidden="true" />
}

export function kindOptionIcon(value: string) {
  return value ? <ModelIcon model={{ kind: value }} /> : <ListFilter aria-hidden="true" />
}

export function roleOptionIcon(value: string) {
  const Icon = value === 'admin' ? ShieldCheck : UserRound
  return <Icon aria-hidden="true" />
}

export function skillCategoryOptionIcon(value: string) {
  const icons = {
    general: Shapes,
    drama: Drama,
    film: Clapperboard,
    animation: Film,
    ecommerce: ShoppingBag,
    packaging: Package,
    ip: UserRound,
  }
  const Icon = icons[value as keyof typeof icons] ?? ListFilter
  return <Icon aria-hidden="true" />
}
