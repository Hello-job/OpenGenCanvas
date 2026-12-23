import labels from './labels.json'
const messages: Record<string, string> = labels
const t = (key: string, values?: Record<string, unknown>) =>
  (messages[key] ?? key.split('.').pop() ?? key).replace(/\{(\w+)\}/g, (s, k) =>
    String(values?.[k] ?? s),
  )
const language = { t }
export const useI18n = () => language
