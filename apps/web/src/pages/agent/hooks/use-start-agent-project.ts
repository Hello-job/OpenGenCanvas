import { useCallback, useRef } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { createCanvas } from '@/pages/canvas/services/canvases'
import { projectMessages } from '@/i18n/messages/projects'
import { agentProjectDraftKey, type AgentProjectDraft } from '../session/project-draft'
import { agentSessionTitle } from '../utils/presentation'

export function useStartAgentProject(userId: string, openProject?: (id: string) => Promise<void>) {
  const navigate = useNavigate()
  const client = useQueryClient()
  const attempt = useRef<{ id: ReturnType<typeof crypto.randomUUID>; name: string } | undefined>(
    undefined,
  )
  return useCallback(
    async (draft: AgentProjectDraft, title = draft.input.text) => {
      const scopeId = `personal:${userId}`
      const name = agentSessionTitle(title.replaceAll('\0', ''))
      // The same PUT can be retried if the server created the project but its reply was lost.
      const project = (attempt.current ??= {
        id: crypto.randomUUID(),
        name: Array.from(name).slice(0, 60).join('') || projectMessages.untitled,
      })
      sessionStorage.setItem(agentProjectDraftKey(userId, project.id), JSON.stringify(draft))
      await createCanvas(project.id, project.name, scopeId)
      void client.invalidateQueries({ queryKey: ['canvases', userId, scopeId] })
      if (openProject) await openProject(project.id)
      else
        await navigate({
          to: '/canvas/$canvasId',
          params: { canvasId: project.id },
          search: { fromWorkbench: 'agent' },
        })
      attempt.current = undefined
    },
    [client, navigate, openProject, userId],
  )
}
