import { callLogMessages as messages } from '@/i18n/messages/call-logs'
export const duration = (value?: number) =>
  value === undefined ? '—' : messages.seconds((value / 1000).toFixed(2))
export const date = (value: string) => new Date(value).toLocaleString('zh-CN')
