import { createFileRoute } from '@tanstack/react-router'
import { AgentMemoryPage } from '@/pages/admin/agent-memory/agent-memory-page'

export const Route = createFileRoute('/_admin/agent')({
  component: AgentMemoryPage,
})
