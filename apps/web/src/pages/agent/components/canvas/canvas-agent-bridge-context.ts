import { createContext } from 'react'
import type { AgentMediaRequest, AgentCanvasOperation } from '@opengencanvas/client/types/agent'
export const CanvasAgentBridgeContext = createContext<{
  mediaRequests?: readonly AgentMediaRequest[]
  approveBatch?: (requests: AgentMediaRequest[], explicit?: boolean) => Promise<void>
  mediaIssues?: Readonly<Record<string, string>>
  decideOperation: (operation: AgentCanvasOperation, approve: boolean) => Promise<void>
  approve: (request: AgentMediaRequest, explicit?: boolean) => Promise<void>
} | null>(null)
