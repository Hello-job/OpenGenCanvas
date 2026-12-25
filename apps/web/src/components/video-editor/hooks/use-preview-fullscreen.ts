import { useEffect, useRef, useState } from 'react'
import type { TimelinePreview } from '../store/timeline-draft'

export function usePreviewFullscreen(timelinePreview: TimelinePreview) {
  const stageRef = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const [mode, setMode] = useState<'native' | 'window'>()

  useEffect(() => {
    const sync = () => {
      if (stageRef.current && document.fullscreenElement === stageRef.current) setMode('native')
      else setMode((current) => (current === 'native' ? undefined : current))
    }
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  useEffect(() => {
    if (!mode) return
    stageRef.current?.focus({ preventScroll: true })
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setMode(undefined)
    }
    if (mode === 'window') window.addEventListener('keydown', closeOnEscape, true)
    return () => {
      window.removeEventListener('keydown', closeOnEscape, true)
      // 直接按 Esc 退出时丢弃未提交的拖动位置，恢复编辑器快捷键。
      timelinePreview.set({})
      opener.current?.focus({ preventScroll: true })
    }
  }, [mode, timelinePreview])

  const toggle = async () => {
    if (mode === 'window') {
      setMode(undefined)
      return
    }
    if (mode === 'native') {
      await document.exitFullscreen()
      return
    }
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (stageRef.current?.requestFullscreen) {
      try {
        await stageRef.current.requestFullscreen()
        return
      } catch {
        // 嵌入页面可能不允许原生全屏，改用窗口预览。
      }
    }
    setMode('window')
  }
  return { stageRef, mode, toggle }
}
