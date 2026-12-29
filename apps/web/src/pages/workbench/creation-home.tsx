import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { useBlocker, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import type { CreativeSkill } from '@opengencanvas/client/types/agent'
import { listScopes } from '@opengencanvas/client/services/api/teams'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { CreationStage } from './components/creation-stage'
import { CreationShortcuts } from './components/creation-shortcuts'
import { PlatformLayout } from '@/layouts/platform-layout'
import type { User } from '@/lib/auth'
import type { CreationMode } from '@/lib/workbench/modes'
import { getCreativeSkills, useStartAgentProject } from '@/pages/agent'
import { workbenchMediaMessages as messages } from '@/i18n/messages/workbench-media'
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
  return (
    <PlatformLayout user={user} scopeId={scopeId} scopeDisabled={locked}>
      <main className="mx-auto w-full max-w-[1600px] px-3 text-sm sm:px-5 md:px-8 md:pt-6">
        <div ref={composer}>
          <CreationStage
            mode={mode}
            personal={personal}
            locked={locked || !scope || scopes.isError}
            onChange={switchMode}
            shortcuts={
              personal &&
              scope && (
                <CreationShortcuts
                  skills={skills}
                  scopeId={scopeSearch}
                  busy={locked || !writable}
                  onSkill={selectSkill}
                />
              )
            }
          >
            {scopes.isPending ? (
              <div className="grid min-h-[158px] place-items-center">
                <Spinner aria-label={messages.loading} />
              </div>
            ) : scopes.isError || !scope ? (
              <div className="grid min-h-[158px] place-items-center">
                <FormError>{scopes.error?.message ?? messages.unavailableScope}</FormError>
                <Button variant="secondary" onClick={() => void scopes.refetch()}>
                  {messages.retry}
                </Button>
              </div>
            ) : mode === 'agent' ? (
              <Suspense
                fallback={
                  <div className="grid min-h-[158px] place-items-center">
                    <Spinner aria-label={messages.loadingAgent} />
                  </div>
                }
              >
                <AgentWorkspace
                  userId={user.id}
                  onSessionChange={changeSession}
                  onStartProject={startProject}
                  home
                  homeReadOnly={!writable}
                  visible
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
              />
            ) : mode === 'digitalHuman' ? (
              <WorkbenchDigitalHumanComposer
                userId={user.id}
                scopeId={scopeId}
                writable={writable}
                active
                onBusyChange={setLocked}
                onDirtyChange={setDirty}
              />
            ) : (
              <WorkbenchAudioComposer
                mode={mode}
                scopeId={scopeId}
                writable={writable}
                active
                onBusyChange={setLocked}
                onDirtyChange={setDirty}
                onOpenCanvas={openCanvas}
              />
            )}
          </CreationStage>
        </div>
        {catalog.isError && (
          <>
            <FormError>{catalog.error.message}</FormError>
            <Button variant="ghost" onClick={() => void catalog.refetch()}>
              {messages.retrySkills}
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
