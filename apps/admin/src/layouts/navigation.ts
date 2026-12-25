import { adminNavigationMessages as messages } from '@/i18n/messages/navigation'
import type { NavigationIconName } from './navigation-icons'

export const navigation = [
  {
    title: messages.gateway,
    items: [
      { label: messages.channelsAndModels, icon: 'layers', to: '/providers' },
      { label: messages.callLogs, icon: 'pulse', to: '/call-logs' },
    ],
  },
  {
    title: messages.retail,
    items: [
      { label: messages.publishedModels, icon: 'routing', to: '/logical-models' },
      { label: messages.modelPrices, icon: 'price', to: '/credit-prices' },
      { label: messages.credits, icon: 'wallet', to: '/credits' },
    ],
  },
  {
    title: messages.creationSettings,
    items: [
      { label: messages.agentMemory, icon: 'memory', to: '/agent' },
      { label: messages.ecommerce, icon: 'store', to: '/ecommerce' },
      { label: messages.toolMedia, icon: 'media', to: '/tool-media' },
      { label: messages.imageTemplates, icon: 'image', to: '/image-templates' },
      { label: messages.creativeSkills, icon: 'sparkles', to: '/skills' },
    ],
  },
  {
    title: messages.platformManagement,
    items: [
      { label: messages.users, icon: 'users', to: '/users' },
      { label: messages.announcement, icon: 'announcement', to: '/settings/announcement' },
      { label: messages.runtimePolicy, icon: 'settings', to: '/settings/runtime-policy' },
      { label: messages.storage, icon: 'storage', to: '/settings/storage' },
    ],
  },
] as const satisfies readonly {
  title: string
  items: readonly { label: string; to: string; icon: NavigationIconName }[]
}[]

export const destinations = navigation.flatMap(({ title, items }) =>
  items.map((item) => ({ ...item, group: title })),
)
