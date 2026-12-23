import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Link, useBlocker, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import type { CreativeSkill } from '@openmera/client/types/agent'
import { listScopes } from '@openmera/client/services/api/teams'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { FormError } from '@openmera/ui/components/ui/form-error'
import { CreationModePicker } from './components/creation-mode-picker'
import { PlatformLayout } from '@/layouts/platform-layout'
import type { User } from '@/lib/auth'
import { type CreationMode } from '@/lib/workbench/modes'
import { AgentOrb } from '@/pages/agent/components/workspace/agent-orb'
import { getCreativeSkills, useStartAgentProject } from '@/pages/agent'
import { projectMessages } from '@/i18n/messages/projects'
import { CreationDiscovery } from './components/creation-discovery'
import { WorkbenchMediaComposer } from './components/composer/workbench-media-composer'
import { WorkbenchDigitalHumanComposer } from './components/digital-human/workbench-digital-human-composer'
import { WorkbenchAudioComposer } from './components/composer/workbench-audio-composer'
const AgentWorkspace = lazy(() =>
  import('@/pages/agent/components/workspace/agent-workspace').then((m) => ({
    default: m.AgentWorkspace,
  })),
)

export function CreationHome({
  user,
  scopeId: scopeSearch,
  mode: requested,
}: {
  user: User
  scopeId?: string
  mode?: CreationMode
}) {
  const scopeId = scopeSearch ?? 'personal:' + user.id
  const personal = scopeId === 'personal:' + user.id
  const mode =
    requested && !(requested === 'agent' && !personal) ? requested : personal ? 'agent' : 'image'
  const scopes = useQuery({
    queryKey: ['teams', user.id, 'scopes'],
    queryFn: ({ signal }) => listScopes(signal),
    retry: false,
  })
  const scope = scopes.data?.scopes.find((s) => s.id === scopeId)
  const writable = !!scope?.permissions.write && scope.resourcesAvailable && !scopes.isError
  const catalog = useQuery({
    queryKey: ['creative-skills', user.id],
    queryFn: getCreativeSkills,
    enabled: !!scope && personal,
    retry: false,
  })
  const skills = catalog.data?.skills ?? []
  const suggestions = skills
    .filter((s) => s.featured)
    .concat(skills.filter((s) => !s.featured))
    .slice(0, 6)
  const [skillRequest, setSkillRequest] = useState<{ skill: CreativeSkill }>()
  const [locked, setLocked] = useState(false)
  const [dirty, setDirty] = useState(false)
  const navigate = useNavigate()
  useEffect(() => {
    if (mode !== 'agent') setSkillRequest(undefined)
  }, [mode])
  const transfer = useRef<CreationMode | undefined>(undefined)
  const composer = useRef<HTMLDivElement>(null)
  useBlocker({
    shouldBlockFn: () => locked && !transfer.current,
    enableBeforeUnload: locked || dirty,
  })
  const openProject = useCallback(
    async (id: string) => {
      transfer.current = 'agent'
      try {
        await navigate({
          to: '/canvas/$canvasId',
          params: { canvasId: id },
          search: { fromWorkbench: 'agent' },
        })
      } finally {
        transfer.current = undefined
      }
    },
    [navigate],
  )
  const startProject = useStartAgentProject(user.id, openProject)
  const changeSession = useCallback(
    async (id?: string) => {
      if (!id) return
      transfer.current = 'agent'
      try {
        await navigate({ to: '/agent', search: { session: id } })
      } finally {
        transfer.current = undefined
      }
    },
    [navigate],
  )
  const openCanvas = async (id: string, node: string) => {
    transfer.current = mode
    try {
      await navigate({
        to: '/canvas/$canvasId',
        params: { canvasId: id },
        search: { node, fromWorkbench: 'audio' },
      })
    } finally {
      transfer.current = undefined
    }
  }
  function switchMode(value: CreationMode) {
    if (!locked)
      void navigate({
        to: '/workbench',
        search: { scopeId: scopeSearch, mode: value },
        resetScroll: false,
      })
  }
  async function selectSkill(skill: CreativeSkill) {
    if (locked || !personal || !writable) return
    if (mode !== 'agent')
      await navigate({
        to: '/workbench',
        search: { scopeId: scopeSearch, mode: 'agent' },
        resetScroll: false,
      })
    setSkillRequest({ skill })
    composer.current?.scrollIntoView({ block: 'center' })
  }
  const picker = (
    <CreationModePicker
      mode={mode}
      scopeId={scopeId}
      personal={personal}
      locked={locked}
      onChange={switchMode}
    />
  )
  return (
    <PlatformLayout user={user} scopeId={scopeId} scopeDisabled={locked}>
      <main className="mx-auto w-full max-w-[1760px] px-4 pt-10 text-sm md:px-10 md:pt-[116px]">
        <header className="mx-auto grid justify-items-center gap-5">
          <div className="flex min-h-12 items-center justify-center gap-3">
            <AgentOrb size={40} />
            <h1 className="font-semibold">你好，今天想要创作什么？</h1>
          </div>
          <nav
            aria-label="创作视图"
            className="flex h-10 w-64 items-center rounded-full bg-field p-0.5 sm:w-80"
          >
            <Link
              to="/workbench"
              search={{ scopeId: scopeSearch, mode: requested }}
              aria-current="page"
              className="grid h-full flex-1 place-items-center rounded-full bg-[#f9f9f9] bg-[radial-gradient(ellipse_at_25%_50%,#ffe4d1,transparent_46%),radial-gradient(ellipse_at_68%_50%,#b0eefb,transparent_55%)] font-medium text-[#161616]"
            >
              生成
            </Link>
            <Link
              to="/canvas"
              search={{ scopeId: scopeSearch }}
              className="grid h-full flex-1 place-items-center rounded-full hover:bg-accent"
            >
              {projectMessages.projects}
            </Link>
          </nav>
        </header>
        <div ref={composer} className="mx-auto mt-6 w-full max-w-[1010px] min-w-0 md:mt-9">
          {scopes.isPending ? (
            <div role="status">读取中…</div>
          ) : scopes.isError || !scope ? (
            <>
              <FormError>{scopes.error?.message ?? '空间不存在或无权访问'}</FormError>
              <Button variant="ghost" onClick={() => void scopes.refetch()}>
                重新读取
              </Button>
            </>
          ) : (
            <div key={mode}>
              {mode === 'agent' ? (
                <Suspense
                  fallback={<div className="h-[158px]" role="status" aria-label="读取 Agent 中" />}
                >
                  <AgentWorkspace
                    userId={user.id}
                    onSessionChange={changeSession}
                    onStartProject={startProject}
                    home
                    homeReadOnly={!writable}
                    visible
                    homeModePicker={picker}
                    homeSkillRequest={skillRequest}
                    onHomeBusyChange={setLocked}
                    onHomeDirtyChange={setDirty}
                  />
                </Suspense>
              ) : mode === 'image' || mode === 'video' ? (
                <WorkbenchMediaComposer
                  kind={mode}
                  userId={user.id}
                  scopeId={scopeId}
                  writable={writable}
                  active
                  onBusyChange={setLocked}
                  onDirtyChange={setDirty}
                  modePicker={picker}
                />
              ) : mode === 'digitalHuman' ? (
                <WorkbenchDigitalHumanComposer
                  userId={user.id}
                  scopeId={scopeId}
                  writable={writable}
                  active
                  onBusyChange={setLocked}
                  onDirtyChange={setDirty}
                  modePicker={picker}
                />
              ) : (
                <WorkbenchAudioComposer
                  mode={mode}
                  scopeId={scopeId}
                  writable={writable}
                  active
                  onBusyChange={setLocked}
                  onDirtyChange={setDirty}
                  modePicker={picker}
                  onOpenCanvas={openCanvas}
                />
              )}
            </div>
          )}
        </div>
        {personal && scope && (
          <div
            className="mx-auto mt-4 flex w-fit max-w-full [scrollbar-width:none] items-center gap-2 overflow-x-auto"
            role="group"
            aria-label="快捷技能"
          >
            {suggestions.map((s) => (
              <Button
                size="sm"
                variant="secondary"
                key={s.id}
                disabled={locked || !writable}
                className="h-9 max-w-44 shrink-0 gap-1 rounded-full border-0 bg-card px-4"
                onClick={() => void selectSkill(s)}
              >
                <span aria-hidden>/</span>
                <span className="truncate">{s.name}</span>
              </Button>
            ))}
            <Link
              to="/explore"
              search={{ scopeId: scopeSearch }}
              className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full bg-card px-4 hover:bg-field"
            >
              更多技能
              <ChevronRight className="size-3.5" />
            </Link>
          </div>
        )}
        {catalog.isError && (
          <>
            <FormError>{catalog.error.message}</FormError>
            <Button variant="ghost" onClick={() => void catalog.refetch()}>
              重新读取技能
            </Button>
          </>
        )}
        {scope && !scopes.isError && (
          <CreationDiscovery
            scopeId={scopeId}
            skills={skills}
            personal={personal}
            onSkill={selectSkill}
            busy={locked || !writable}
          />
        )}
      </main>
    </PlatformLayout>
  )
}
