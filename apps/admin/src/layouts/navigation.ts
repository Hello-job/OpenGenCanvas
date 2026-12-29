import { adminNavigationMessages as messages } from '@/i18n/messages/navigation'
import { Activity, Layers, Settings, Sparkles, Users, type LucideIcon } from 'lucide-react'
import type { NavigationIconName } from './navigation-icons'

export const navigation = [
  {
    title: messages.gateway,
    icon: Layers,
    items: [
      { label: messages.channelsAndModels, icon: 'layers', to: '/providers' },
      { label: messages.publishedModels, icon: 'routing', to: '/logical-models' },
      { label: messages.modelPrices, icon: 'price', to: '/credit-prices' },
    ],
  },
  {
    title: messages.callLogs,
    icon: Activity,
    items: [{ label: messages.callLogs, icon: 'pulse', to: '/call-logs' }],
  },
  {
    title: messages.operations,
    icon: Users,
    items: [
      { label: messages.users, icon: 'users', to: '/users' },
      { label: messages.credits, icon: 'wallet', to: '/credits' },
      { label: messages.announcement, icon: 'announcement', to: '/settings/announcement' },
    ],
  },
  {
    title: messages.creationSettings,
    icon: Sparkles,
    items: [
      { label: messages.creativeSkills, icon: 'sparkles', to: '/skills' },
      { label: messages.imageTemplates, icon: 'image', to: '/image-templates' },
      { label: messages.toolMedia, icon: 'media', to: '/tool-media' },
      { label: messages.ecommerce, icon: 'store', to: '/ecommerce' },
      { label: messages.agentMemory, icon: 'memory', to: '/agent' },
    ],
  },
  {
    title: messages.platformManagement,
    icon: Settings,
    items: [
      { label: messages.runtimePolicy, icon: 'settings', to: '/settings/runtime-policy' },
      { label: messages.storage, icon: 'storage', to: '/settings/storage' },
    ],
  },
] as const satisfies readonly {
  title: string
  icon: LucideIcon
  items: readonly { label: string; to: string; icon: NavigationIconName }[]
}[]

export const destinations = navigation.flatMap(({ title, items }) =>
  items.map((item) => ({ ...item, group: title })),
)
