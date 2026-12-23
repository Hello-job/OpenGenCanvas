import { useCallback, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { PlatformLayout } from '@/layouts/platform-layout'
import { AgentWorkspace } from '@/pages/agent/components/workspace/agent-workspace'
import { useStartAgentProject } from '@/pages/agent/hooks/use-start-agent-project'
import type { AgentConversationDraft } from '@/pages/agent/utils/recovery'
import type { User } from '@/lib/auth'

export function AgentPage({
  user,
  sessionId,
  initialSkill,
}: {
  user: User
  sessionId?: string
  initialSkill?: string
}) {
  const navigate = useNavigate()
  const startProject = useStartAgentProject(user.id)
  const [conversationDraft, setConversationDraft] = useState<AgentConversationDraft>()
  const changeSession = useCallback(
    (id?: string, draft?: AgentConversationDraft) => {
      setConversationDraft(draft)
      return navigate({ to: '/agent', search: id ? { session: id } : {} })
    },
    [navigate],
  )
  return (
    <PlatformLayout user={user} contained>
      <main className="flex min-h-0 flex-1 flex-col">
        <AgentWorkspace
          key={JSON.stringify([initialSkill, sessionId])}
          initialSkill={initialSkill}
          userId={user.id}
          sessionId={sessionId}
          conversationDraft={sessionId ? undefined : conversationDraft}
          onSessionChange={changeSession}
          onStartProject={startProject}
        />
      </main>
    </PlatformLayout>
  )
}
