import type { KeyboardEvent } from 'react'
import {
  adjacentEditFrame,
  clipDuration,
  isMainClip,
  duplicateClip,
  previewDuration,
  moveVideo,
  splitClip,
} from '../../utils/timeline'
import type { useVideoEditor } from '../../hooks/use-video-editor'

type VideoEditorSession = ReturnType<typeof useVideoEditor>

export function toggleVideoEditorPlayback(session: VideoEditorSession) {
  const duration = previewDuration(session.doc)
  if (session.busy || session.readOnly || !duration || session.missing) return
  if (session.time >= duration) session.setTime(0)
  session.setPlaying(!session.playing)
}

export function handleVideoEditorKeyDown(
  e: KeyboardEvent<HTMLElement>,
  session: VideoEditorSession,
) {
  const { doc, selected } = session
  const disabled = Boolean(session.busy) || session.readOnly
  const clip = doc.clips.find((item) => item.id === selected)

  e.stopPropagation()
  if (e.defaultPrevented || e.nativeEvent.isComposing) return
  const target = e.target as HTMLElement
  if (target.closest('input,textarea,[contenteditable=true]')) return
  if (e.code === 'Space') {
    if (target.closest('[data-video-editor-controls] button')) return
    e.preventDefault()
    toggleVideoEditorPlayback(session)
  }
  if (disabled) return
  const command = e.ctrlKey || e.metaKey
  if (command && !e.altKey) {
    const key = e.key.toLowerCase()
    if (key === 'a') {
      e.preventDefault()
      session.setSelection(doc.clips.map((item) => item.id))
      return
    }
    if (key === 's' && e.shiftKey) {
      e.preventDefault()
      void session.toggleAudioSeparation()
      return
    }
    if ((key === 'c' || key === 'x') && session.selectedIds.length) {
      if (window.getSelection()?.toString()) return
      e.preventDefault()
      session.copyClip(clip, key === 'x')
      return
    }
    if (key === 'v' && session.canPaste) {
      e.preventDefault()
      session.pasteClip()
      return
    }
  }
  if (command && e.key.toLowerCase() === 'z') {
    e.preventDefault()
    if (e.shiftKey) session.redo()
    else session.undo()
  }
  if (session.selectedIds.length && (e.key === 'Delete' || e.key === 'Backspace')) {
    e.preventDefault()
    e.currentTarget.focus({ preventScroll: true })
    session.removeClips()
  }
  if (
    !command &&
    !e.altKey &&
    (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
    (!target.closest('button,[role=slider],[role=separator],[role=tab]') ||
      !!target.closest('[data-edit-clip] > button[aria-pressed]'))
  ) {
    e.preventDefault()
    session.stop()
    session.setTime(
      Math.max(
        0,
        Math.min(
          previewDuration(doc),
          adjacentEditFrame(
            session.getPlaybackTime(),
            e.key === 'ArrowLeft' ? -1 : 1,
            doc.frameRate,
          ),
        ),
      ),
    )
  }
  if ((e.key.toLowerCase() === 's' && !command) || (command && e.key.toLowerCase() === 'b')) {
    e.preventDefault()
    const time = session.getPlaybackTime()
    const active =
      clip ??
      doc.clips.find((c) => isMainClip(c) && time >= c.start && time < c.start + clipDuration(c))
    if (!active) return
    const next = splitClip(doc, active.id, time, crypto.randomUUID())
    if (next !== doc) {
      session.commit(next)
      session.setSelected(active.id)
    }
  }
  if (
    selected &&
    clip?.kind === 'video' &&
    e.altKey &&
    ['ArrowLeft', 'ArrowRight'].includes(e.key)
  ) {
    e.preventDefault()
    session.commit(moveVideo(doc, selected, e.key === 'ArrowLeft' ? -1 : 1))
  }
  if (command && e.key.toLowerCase() === 'd' && clip) {
    e.preventDefault()
    const id = crypto.randomUUID()
    const next = duplicateClip(doc, clip.id, id)
    if (next === doc) return
    session.commit(next)
    session.setSelected(id)
  }
}
