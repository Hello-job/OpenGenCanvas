import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { StudioDialog } from '@/pages/studio/components/dialog'
import { StudioViewport } from '@/pages/studio/components/viewport/viewport'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { createStudioSession, type StudioSession } from '@/pages/studio/store/studio-session'
import type { StudioAgentController } from '@/pages/studio/hooks/use-studio-agent'
import { studioPrepared, studioMissingBuild } from '@/pages/studio/scene/prepared'
import type { AgentRunDetail } from '@opengencanvas/client/types/agent'
import type { StudioRuntime } from '@/pages/studio/rendering/runtime'
import { mergeStudioResult } from '@/pages/studio/scene/merge'

export function StudioResultPreview({
  turn,
  session,
  agent,
  onClose,
}: {
  turn: AgentRunDetail
  session: StudioSession
  agent: StudioAgentController
  onClose: () => void
}) {
  const [preview] = useState(() => createStudioSession(session.store.getState().projectId)),
    runtimeRef = useRef<StudioRuntime | null>(null)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const currentDocument = useStore(session.store, (s) => s.document)
  const playing = useStore(preview.store, (s) => s.playing),
    result = useMemo(() => studioPrepared(turn), [turn])
  useEffect(() => {
    if (!result) return
    const state = session.store.getState()
    preview.store.setState({
      ...state,
      document: mergeStudioResult(
        state.document,
        result.baseDocument ?? state.document,
        result,
        true,
      ),
      assets: result.build ? [...state.assets, result.build.asset] : state.assets,
      selectedId: null,
      cameraId: 'timeline',
      time: 0,
      playing: true,
      editing: false,
      mode: 'saved',
      hydrated: true,
    })
  }, [result, preview, session])
  return (
    <StudioDialog title="生成结果" open onOpenChange={onClose} className="w-[1000px]" locked={busy}>
      <div className="relative h-[55dvh] bg-panel">
        <StudioViewport session={preview} runtimeRef={runtimeRef} onError={setError} />
      </div>
      {error && <FormError>{error}</FormError>}
      <div className="flex items-center justify-between p-4">
        <Button variant="ghost" onClick={() => preview.store.setState({ playing: !playing })}>
          {playing ? '暂停' : '播放'}
        </Button>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button
            disabled={busy || !result}
            onClick={() => {
              setBusy(true)
              void agent
                .apply(turn, true)
                .then(onClose)
                .catch((e: unknown) => setError(e instanceof Error ? e.message : '应用失败'))
                .finally(() => setBusy(false))
            }}
          >
            {studioMissingBuild(currentDocument, result, turn.run.id)
              ? '恢复生成结果'
              : '替换当前场景'}
          </Button>
        </div>
      </div>
    </StudioDialog>
  )
}
