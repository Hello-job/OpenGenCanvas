import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useEffect, useRef, type MutableRefObject } from 'react'
import { useStore } from 'zustand'
import { Box } from 'lucide-react'
import type { StudioSession } from '@/pages/studio/store/studio-session'
import type { StudioRuntime } from '@/pages/studio/rendering/runtime'
import { cn } from '@opengencanvas/ui/lib/utils'

export function StudioViewport({
  session,
  runtimeRef,
  onError,
  sidePanelOpen = false,
}: {
  session: StudioSession
  runtimeRef: MutableRefObject<StudioRuntime | null>
  onError: (error: string) => void
  sidePanelOpen?: boolean
}) {
  const host = useRef<HTMLDivElement>(null),
    cameraPreview = useRef<HTMLDivElement>(null),
    errorHandler = useRef(onError)
  useEffect(() => {
    errorHandler.current = onError
  }, [onError])
  const hydrated = useStore(session.store, (s) => s.hydrated)
  const selectedCamera = useStore(session.store, (s) =>
    s.tree.find((item) => item.id === s.selectedId && item.kind === 'camera'),
  )
  const aspectRatio = useStore(session.store, (s) => s.document.aspectRatio)
  const exporting = useStore(session.store, (s) => s.exporting)
  const previewing = useStore(session.store, (s) => !!s.cameraId && s.cameraId !== 'top')
  const empty = useStore(
    session.store,
    (s) => !s.document.baseAssetId && !s.document.entities.length,
  )
  useEffect(() => {
    if (!host.current || !hydrated) return
    let cancelled = false,
      dispose: (() => void) | undefined
    void import('@/pages/studio/rendering/runtime')
      .then(({ StudioRuntime: Runtime }) => {
        if (cancelled || !host.current) return
        try {
          const runtime = new Runtime(host.current, {
            tree: (tree) => session.store.setState({ tree }),
            select: (selectedId) => session.store.setState({ selectedId }),
            change: (item) => session.update(item, item),
            time: (time) => session.store.setState({ time }),
            error: (message) => errorHandler.current(message),
            editing: (editing) => session.store.setState({ editing }),
          })
          runtimeRef.current = runtime
          runtime.setCameraPreview(cameraPreview.current)
          const sync = () => {
            const state = session.store.getState()
            void runtime.setDocument(state.document, state.assets)
            runtime.select(state.selectedId)
            runtime.setMode(state.transformMode)
            runtime.setGrid(
              state.gridVisible ?? (!state.document.baseAssetId && !state.document.entities.length),
            )
            runtime.setCamera(state.cameraId)
            runtime.setPlayback(state.time, state.playing)
            runtime.setPlaybackRate(state.playbackRate)
          }
          sync()
          const unsubscribe = session.store.subscribe((state, old) => {
            if (state.document !== old.document || state.assets !== old.assets)
              void runtime.setDocument(state.document, state.assets)
            if (state.gridVisible !== old.gridVisible || state.document !== old.document)
              runtime.setGrid(
                state.gridVisible ??
                  (!state.document.baseAssetId && !state.document.entities.length),
              )
            if (state.selectedId !== old.selectedId) runtime.select(state.selectedId)
            if (state.transformMode !== old.transformMode) runtime.setMode(state.transformMode)
            if (state.cameraId !== old.cameraId) runtime.setCamera(state.cameraId)
            if (state.time !== old.time || state.playing !== old.playing)
              runtime.setPlayback(state.time, state.playing)
            if (state.playbackRate !== old.playbackRate) runtime.setPlaybackRate(state.playbackRate)
          })
          dispose = () => {
            unsubscribe()
            runtime.dispose()
            session.store.setState({ editing: false })
            if (runtimeRef.current === runtime) runtimeRef.current = null
          }
        } catch (e) {
          errorHandler.current(e instanceof Error ? e.message : 'WebGL 渲染不可用')
        }
      })
      .catch(() => {
        errorHandler.current('3D 编辑器加载失败，请刷新重试')
      })
    return () => {
      cancelled = true
      dispose?.()
    }
  }, [session, runtimeRef, hydrated])
  return (
    <div
      className={cn('[container-type:size] absolute inset-0', previewing && 'top-16 max-xl:top-28')}
      ref={host}
    >
      <div
        ref={cameraPreview}
        role="img"
        aria-label={`${selectedCamera?.name ?? '相机'} 实时预览`}
        hidden={!selectedCamera || exporting || previewing}
        className={cn(
          'absolute top-28 right-3 z-10 box-content border border-border-strong shadow-panel',
          sidePanelOpen && 'lg:right-[354px]',
        )}
        style={{
          aspectRatio: aspectRatio.replace(':', '/'),
          width: `min(280px, 40cqw, calc(35cqh * ${Number(aspectRatio.split(':')[0]) / Number(aspectRatio.split(':')[1])}))`,
        }}
      />
      {empty && (
        <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center text-white/20">
          <Box className="size-12" aria-hidden="true" />
        </div>
      )}
      {!hydrated && (
        <div className="absolute inset-0 grid place-items-center">
          <Spinner aria-label="正在载入" />
        </div>
      )}
    </div>
  )
}
