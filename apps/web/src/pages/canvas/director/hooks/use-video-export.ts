import { useCallback, useEffect, useRef, useState } from 'react'
import {
  directorVideoFrame,
  encodeDirectorViewportVideo,
  isDirectorVideoExportSupported,
  recordDirectorViewportVideo,
  waitForDirectorViewportFrame,
  waitForDirectorVideoFrame,
  type DirectorVideoOptions,
} from '@/pages/canvas/director/rendering/capture'
import { useDirectorDeskSessionStore as session } from '@/pages/canvas/director/store/director-session'
import { getDirectorTimelineDuration } from '@/pages/canvas/director/utils/camera-motion-timeline'
export type DirectorVideoExportStatus = 'idle' | 'exporting' | 'done' | 'error'
async function recordTimeline(duration: number, signal: AbortSignal) {
  let clear = () => {}
  const end = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('视频录制超时')), duration * 3000 + 10000)
    const onAbort = () => reject(new DOMException('导出已取消', 'AbortError'))
    signal.addEventListener('abort', onAbort, { once: true })
    const unsubscribe = session.subscribe((s) => {
      if (!s.motionPlaying && s.motionProgress >= 0.999) resolve()
    })
    clear = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      unsubscribe()
    }
  })
  void end.catch(() => {})
  try {
    return await recordDirectorViewportVideo({
      signal,
      onRecordingStarted: () => session.getState().setMotionPlaying(true),
      waitForPlaybackEnd: () => end,
    })
  } finally {
    clear()
  }
}

export function useDirectorVideoExport(
  onVideoReady: (file: File) => Promise<boolean>,
  before: (options?: DirectorVideoOptions) => Promise<'record' | 'resume' | false>,
) {
  const [status, setStatus] = useState<DirectorVideoExportStatus>('idle')
  const [error, setError] = useState('')
  const controller = useRef<AbortController | null>(null),
    mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      controller.current?.abort()
    }
  }, [])
  const supported = typeof VideoEncoder !== 'undefined'
  const exportVideo = useCallback(
    async (options?: DirectorVideoOptions) => {
      if (controller.current) return false
      const abort = new AbortController()
      controller.current = abort
      setStatus('exporting')
      setError('')
      let restore = () => {}
      let unsubscribe = () => {}
      try {
        const initial = session.getState()
        if (!initial.project) throw new Error('场景已关闭')
        const duration = getDirectorTimelineDuration(initial.project)
        if (duration <= 0 || duration > 600) throw new Error('时间线需要在 0 到 600 秒以内')
        const frame = options
          ? directorVideoFrame(options, duration, initial.project, initial.directorViewSnapshot)
          : null
        const mode = await before(options)
        abort.signal.throwIfAborted()
        if (!mode) {
          setStatus('error')
          return false
        }
        if (mode === 'resume') {
          const ok = await onVideoReady(new File([], 'resume'))
          if (mounted.current) setStatus(ok ? 'done' : 'error')
          return ok
        }
        if (options ? !supported : !isDirectorVideoExportSupported()) {
          throw new Error('当前浏览器不支持该视频编码方式')
        }
        const current = session.getState()
        if (
          current.activeNodeId !== initial.activeNodeId ||
          current.project !== initial.project ||
          (options && !current.editable)
        ) {
          throw new Error('场景已变更，请重新导出')
        }
        restore = () => {
          if (session.getState().activeNodeId === initial.activeNodeId) {
            session.setState({
              videoExporting: false,
              videoFrame: null,
              motionPlaying: options ? initial.motionPlaying : false,
              ...(options ? { motionProgress: initial.motionProgress } : {}),
            })
          }
        }
        session.setState({
          videoExporting: true,
          videoFrame: frame,
          motionProgress: options ? options.start / duration : 0,
          motionPlaying: false,
        })
        if (frame) await waitForDirectorVideoFrame(frame, abort.signal)
        await waitForDirectorViewportFrame(current.project)
        if (!session.getState().videoExporting) throw new DOMException('导出已取消', 'AbortError')
        abort.signal.throwIfAborted()
        unsubscribe = session.subscribe((s) => {
          if (!s.videoExporting || s.activeNodeId !== initial.activeNodeId) abort.abort()
          else if (options && (!s.editable || s.project !== current.project))
            abort.abort(new Error('场景或编辑权限已变更，请重新导出'))
        })
        const file = options
          ? await encodeDirectorViewportVideo(options, abort.signal, (time) =>
              session.getState().setMotionProgress(time / duration),
            )
          : await recordTimeline(duration, abort.signal)
        abort.signal.throwIfAborted()
        unsubscribe()
        unsubscribe = () => {}
        restore()
        restore = () => {}
        const ok = await onVideoReady(file)
        if (mounted.current) setStatus(ok ? 'done' : 'error')
        return ok
      } catch (cause) {
        if (mounted.current) {
          setError(cause instanceof Error ? cause.message : '视频导出失败')
          setStatus('error')
        }
        return false
      } finally {
        unsubscribe()
        restore()
        controller.current = null
      }
    },
    [before, onVideoReady, supported],
  )
  return { exportVideo, status, supported, error }
}
