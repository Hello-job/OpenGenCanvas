import { createContext } from 'react'
import type { AgentMediaRequest } from '@opengencanvas/client/types/agent'
import type { MediaFollowupMode } from '@/pages/agent/utils/media-followup'

export const MediaFollowupContext = createContext<{
  disabled: boolean
  select: (request: AgentMediaRequest, mode: MediaFollowupMode, index: number) => void
} | null>(null)
