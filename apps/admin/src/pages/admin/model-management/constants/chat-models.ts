import type { ChatConfig } from '../types'

export const defaultChatConfig: ChatConfig = {
  compatibilityProfile: 'generic-chat-v1',
  maxTokensField: 'max_tokens',
  includeUsage: false,
  supportsImages: false,
  maxImages: 0,
  capabilitySource: '',
  allowedReasoningEfforts: [],
  reasoningEffort: 'provider-default',
}

export const reasoningEfforts: ChatConfig['allowedReasoningEfforts'] = [
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
]
