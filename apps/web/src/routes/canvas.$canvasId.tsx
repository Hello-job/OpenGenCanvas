import { useMemo } from 'react'
import { studioSkill } from '@opengencanvas/client/lib/creative-studios'
import {
  catalogSearch,
  findImageShortcut,
  shortcutResourceId,
  type CatalogGroup,
  type ImageShortcut,
} from '@opengencanvas/client/lib/tool-catalog'
import { createFileRoute } from '@tanstack/react-router'
import { CanvasWorkspace } from '@/pages/canvas/canvas-page'
export const Route = createFileRoute('/canvas/$canvasId')({
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    fromWorkbench?: 'audio' | 'agent'
    fromStudio?: 'marketing' | 'drama'
    studioSkill?: string
    agentSession?: string
    edit?: ImageShortcut['id']
    fromTool?: ImageShortcut['id']
    category?: CatalogGroup
    viewResult?: string
    ask?: 'video-reverse'
    reverseJob?: string
    scene3DDirectorNodeId?: string
    node?: string
  } => ({
    fromWorkbench:
      search.fromWorkbench === 'audio' || search.fromWorkbench === 'agent'
        ? search.fromWorkbench
        : undefined,
    fromStudio:
      search.fromStudio === 'marketing' || search.fromStudio === 'drama'
        ? search.fromStudio
        : undefined,
    studioSkill: studioSkill(search.studioSkill),
    edit: findImageShortcut(search.edit)?.id,
    node: shortcutResourceId(search.node),
    scene3DDirectorNodeId: shortcutResourceId(search.scene3DDirectorNodeId),
    ask:
      search.fromTool === 'reverse' &&
      search.ask === 'video-reverse' &&
      shortcutResourceId(search.node)
        ? 'video-reverse'
        : undefined,
    reverseJob:
      search.fromTool === 'reverse' && search.ask === 'video-reverse'
        ? shortcutResourceId(search.reverseJob)
        : undefined,
    viewResult: shortcutResourceId(search.viewResult),
    fromTool: findImageShortcut(search.fromTool)?.id,
    category: catalogSearch(search).category,
    agentSession:
      typeof search.agentSession === 'string' && /^[0-9a-f-]{36}$/i.test(search.agentSession)
        ? search.agentSession
        : undefined,
  }),
  component: Page,
})
function Page() {
  const navigate = Route.useNavigate()
  const { canvasId } = Route.useParams()
  const { user } = Route.useRouteContext()
  const {
    scene3DDirectorNodeId,
    agentSession,
    edit,
    node,
    ask,
    reverseJob,
    fromTool,
    viewResult,
    studioSkill,
    fromStudio,
    fromWorkbench,
  } = Route.useSearch()
  const directorEntry = useMemo(
    () => ({
      nodeId: scene3DDirectorNodeId,
      navigate: (nodeId?: string) =>
        void navigate({
          replace: true,
          resetScroll: false,
          search: (previous) => ({ ...previous, scene3DDirectorNodeId: nodeId }),
        }),
    }),
    [navigate, scene3DDirectorNodeId],
  )
  return (
    <CanvasWorkspace
      key={canvasId}
      canvasId={canvasId}
      userId={user.id}
      userEmail={user.email}
      directorEntry={directorEntry}
      reverseVideo={ask && node ? { nodeId: node, job: reverseJob } : undefined}
      shortcut={
        viewResult && (fromTool === 'layers' || fromTool === 'panorama')
          ? { tool: fromTool, nodeId: viewResult, preview: true }
          : edit && node
            ? { tool: edit, nodeId: node }
            : undefined
      }
      initialAgentSession={agentSession}
      openAgent={fromWorkbench === 'agent'}
      initialSkill={studioSkill}
      initialAudioNode={fromWorkbench === 'audio' ? node : undefined}
      initialBriefNode={fromStudio && !agentSession ? node : undefined}
    />
  )
}
