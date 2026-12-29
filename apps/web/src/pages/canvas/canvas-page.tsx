import { canvasMessages } from '@/i18n/messages/canvas'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import type { ImageShortcut } from '@opengencanvas/client/lib/tool-catalog'
import { VideoReverseCanvasPanel } from './video-reverse-canvas-panel'
import { ImageShortcutEntry } from './image-shortcut-entry'
import { CanvasAgentLauncher } from '@/pages/agent/components/canvas/canvas-agent-launcher'
import { CanvasAgentBridgeContext } from '@/pages/agent/components/canvas/canvas-agent-bridge-context'
import { useAgentCanvasBridge } from '@/pages/agent/hooks/use-agent-canvas-bridge'
import { ToolWorkspaceHost } from '@/pages/canvas/components/tools/workspace-host'
import { ImageGenerationContext } from '@/pages/canvas/components/nodes/image/execution-context'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useStore } from 'zustand'
import { useCanvasPersistence } from '@/pages/canvas/hooks/use-canvas-persistence'
import { CanvasPreviewViewport } from './components/canvas-preview-image'
import { ReactFlowProvider } from '@xyflow/react'
import { accountRequest } from '@opengencanvas/client/services/api/auth'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { useImageGeneration } from '@/pages/canvas/hooks/use-image-generation'
import {
  DirectorEntryContext,
  type DirectorEntry,
  EditorContext,
  PersistenceContext,
} from '@/pages/canvas/components/context'
import { CanvasEditor } from '@/pages/canvas/components/canvas-editor'

const StableCanvasEditor = memo(CanvasEditor)

export function CanvasWorkspace({
  canvasId,
  userId,
  userEmail,
  initialAgentSession,
  openAgent,
  initialSkill,
  directorEntry,
  initialAudioNode,
  initialBriefNode,
  shortcut,
  reverseVideo,
}: {
  canvasId: string
  userId: string
  userEmail: string
  reverseVideo?: { nodeId: string; job?: string }
  shortcut?: { tool: ImageShortcut['id']; nodeId: string; preview?: boolean }
  initialAgentSession?: string
  openAgent?: boolean
  initialSkill?: string
  directorEntry?: DirectorEntry
  initialAudioNode?: string
  initialBriefNode?: string
}) {
  const queryClient = useQueryClient()
  const [store] = useState(() => {
    const state = createCanvasEditor(
      [],
      queryClient,
      `${userId}:${canvasId}:${crypto.randomUUID()}`,
    )
    state.commands.setWritable(false)
    return state
  })
  const persistence = useCanvasPersistence(store, userId, canvasId)
  const hydration = useStore(store.session, (s) => s.hydration)
  const focusedAudio = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!hydration || !initialAudioNode || focusedAudio.current === initialAudioNode) return
    if (store.read().nodes.some((n) => n.type === 'audio' && n.id === initialAudioNode)) {
      store.commands.select(initialAudioNode)
      focusedAudio.current = initialAudioNode
    }
  }, [hydration, initialAudioNode, store])
  const focusedBrief = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!hydration || !initialBriefNode || focusedBrief.current === initialBriefNode) return
    const graph = store.read()
    const sources = new Set(
      graph.edges.filter((e) => e.target === initialBriefNode).map((e) => e.source),
    )
    const ids = graph.nodes
      .filter(
        (n) =>
          n.id === initialBriefNode ||
          sources.has(n.id) ||
          (n.id === canvasId && n.type === 'image'),
      )
      .map((n) => n.id)
    if (ids.length) store.commands.selectMany(ids)
    focusedBrief.current = initialBriefNode
  }, [canvasId, hydration, initialBriefNode, store])
  const writable = useStore(store.session, (s) => s.writable)
  const scopeId = useStore(store.session, (s) => s.scopeId)
  const personal = scopeId?.startsWith('personal:') === true
  const beforeGenerate = useCallback(
    (nodeId: string) => persistence.controller.beforeGenerate(nodeId),
    [persistence.controller],
  )
  const generation = useImageGeneration(store, beforeGenerate)
  const modelCatalog = useQuery({
    queryKey: store.modelsKey,
    queryFn: async () => ({
      ...(await accountRequest<{ models: ModelTemplate[] }>('models')),
      status: '',
    }),
    staleTime: 0,
    refetchInterval: 15_000,
    refetchOnWindowFocus: 'always',
    retry: false,
  })
  useEffect(() => {
    if (hydration && writable && modelCatalog.isSuccess) store.commands.initializeModels()
  }, [store, hydration, writable, modelCatalog.isSuccess, modelCatalog.data])
  const bridge = useAgentCanvasBridge(
    store,
    persistence.controller,
    userId,
    canvasId,
    personal && !!hydration && modelCatalog.isSuccess && !modelCatalog.isFetching,
  )
  const refetch = generation.query.refetch
  const refresh = useCallback(() => {
    void refetch()
  }, [refetch])
  const generationValue = useMemo(
    () => ({ submit: generation.submit, refresh, error: generation.query.error?.message ?? '' }),
    [generation.submit, refresh, generation.query.error?.message],
  )
  const videoAskOpen = !!reverseVideo
  const agentControl = useMemo(
    () =>
      personal ? (
        <CanvasAgentLauncher
          userId={userId}
          greetingName={userEmail.split('@', 1)[0]}
          initiallyMinimized={videoAskOpen}
          initialSessionId={initialAgentSession}
          initiallyOpen={openAgent}
          initialSkill={initialSkill}
        />
      ) : null,
    [userId, userEmail, initialAgentSession, initialSkill, openAgent, personal, videoAskOpen],
  )
  if (!hydration)
    return (
      <main className="grid h-dvh place-content-center gap-4 text-center text-sm text-soft">
        <p role="status">{persistence.status.message || canvasMessages.loading}</p>
        {persistence.status.mode === 'error' && (
          <button onClick={() => window.location.reload()}>{canvasMessages.reload}</button>
        )}
      </main>
    )
  return (
    <EditorContext.Provider value={store}>
      <PersistenceContext.Provider value={persistence}>
        <ReactFlowProvider key={hydration}>
          <ImageGenerationContext.Provider value={generationValue}>
            <CanvasAgentBridgeContext.Provider value={bridge}>
              <ToolWorkspaceHost>
                {shortcut && <ImageShortcutEntry {...shortcut} />}
                <DirectorEntryContext.Provider value={directorEntry}>
                  <CanvasPreviewViewport initialZoom={store.read().viewport.zoom}>
                    <StableCanvasEditor agentControl={agentControl} />
                  </CanvasPreviewViewport>
                </DirectorEntryContext.Provider>
                {reverseVideo && scopeId && (
                  <VideoReverseCanvasPanel
                    {...reverseVideo}
                    userId={userId}
                    scopeId={scopeId}
                    writable={writable}
                  />
                )}
                {(bridge.error || bridge.query.isError) && (
                  <FormError>{bridge.error || canvasMessages.batchStatusFailed}</FormError>
                )}
              </ToolWorkspaceHost>
            </CanvasAgentBridgeContext.Provider>
          </ImageGenerationContext.Provider>
        </ReactFlowProvider>
      </PersistenceContext.Provider>
    </EditorContext.Provider>
  )
}
