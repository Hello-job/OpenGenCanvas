import {
  catalogSearch,
  findVideoWorkflow,
  shortcutResourceId,
  type VideoWorkflow,
} from '@opengencanvas/client/lib/tool-catalog'
import { createFileRoute } from '@tanstack/react-router'
import { requireUser } from '@/lib/auth'
import { remakeModes, type RemakeMode } from '@/lib/video-tool/workflows'
import { VideoGeneratorPage } from '@/pages/tools/video-generator/video-generator-page'

export const Route = createFileRoute('/tools/video-generator')({
  beforeLoad: ({ location }) => requireUser(false, location.pathname + location.searchStr),
  validateSearch: (
    s: Record<string, unknown>,
  ): ReturnType<typeof catalogSearch> & {
    reverse?: string
    job?: string
    workflow?: VideoWorkflow
    remakeMode?: RemakeMode['id']
  } => ({
    ...catalogSearch(s),
    reverse: !s.workflow ? shortcutResourceId(s.reverse) : undefined,
    job: s.workflow === 'retake' ? shortcutResourceId(s.job) : undefined,
    workflow: findVideoWorkflow(s.workflow)?.id,
    remakeMode:
      s.workflow === 'remake' ? remakeModes.find((m) => m.id === s.remakeMode)?.id : undefined,
  }),
  component: Page,
})

function Page() {
  const { user } = Route.useRouteContext()
  const { scopeId, workflow, remakeMode, job, reverse } = Route.useSearch()
  return (
    <VideoGeneratorPage
      user={user}
      scopeId={scopeId}
      workflow={workflow}
      initialRemakeMode={remakeMode}
      retakeJob={job}
      reverseRequest={reverse}
    />
  )
}
