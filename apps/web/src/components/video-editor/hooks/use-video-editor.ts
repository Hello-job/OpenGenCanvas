import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type SetStateAction,
} from 'react'
import { defaultTranslate } from '../video-editor-context'
import { linkedTrackCollision } from '../utils/linked-tracks'
import { copyTimelineClips, pasteTimelineClips } from '../utils/clip-clipboard'
import { insertMedia, type MediaPlacement } from '../utils/media-placement'
import { updateMediaClips } from '../utils/media-edits'
import { readEditTransitions } from '../utils/read-edit-transitions'
import { previewDuration, normalizeEdit } from '../utils/timeline'
import { rememberedSources, sourceKey, useConnectedSources } from './use-connected-sources'
import { loadEditSource } from '../components/media/media-metadata'
import { isSubtitle, MAX_SUBTITLES, updateEditClip } from '../utils/subtitles'
import type {
  EditClip,
  MediaClip,
  VideoEditDocument,
  VideoEditorOptions,
  VideoEditorExportSettings,
} from '../types'

export function useVideoEditor({
  value,
  sources,
  onChange,
  readOnly = false,
  autoImport = false,
  services = {},
  translate: t = defaultTranslate,
  onExport,
}: VideoEditorOptions) {
  const doc = useMemo(() => readEditTransitions(value), [value])
  const [linking, setLinking] = useState(true)
  const [linked, setLinked] = useState({
    overlay: true,
    audio: true,
    text: true,
    subtitles: true,
    color: true,
  })
  const [copied, setCopied] = useState<ReturnType<typeof copyTimelineClips>>()
  const [selection, setSelection] = useState<string[]>([])
  const selectedIds = useMemo(() => {
    const existing = new Set(doc.clips.map((clip) => clip.id))
    return selection.filter((id) => existing.has(id))
  }, [selection, doc.clips])
  const selected = selectedIds.length === 1 ? selectedIds[0] : null
  const setSelected = useCallback((id: string | null) => setSelection(id ? [id] : []), [])
  const [{ time, seekRequest }, setPosition] = useState({
    time: 0,
    seekRequest: { time: 0 },
  })
  const setTime = useCallback((action: SetStateAction<number>) => {
    setPosition((position) => {
      const next = typeof action === 'function' ? action(position.time) : action
      if (next === position.time && typeof action === 'function') return position
      if (next === position.time && next === position.seekRequest.time) return position
      return { time: next, seekRequest: { time: next } }
    })
  }, [])
  const reportTime = useCallback((next: number) => {
    // 播放进度可能延后提交。只有主动定位才改变预览的定位目标。
    setPosition((position) => (position.time === next ? position : { ...position, time: next }))
  }, [])
  const [playing, setPlaying] = useState(false)
  const playbackFrame = useRef<{
    time: number
    seekRequest: typeof seekRequest
  }>(null)
  const recordPlaybackFrame = (current: number) => {
    playbackFrame.current = { time: current, seekRequest }
  }
  const getPlaybackTime = () => {
    const frame = playbackFrame.current
    return playing && frame?.seekRequest === seekRequest ? frame.time : time
  }
  const [busy, setBusy] = useState<'import' | 'export' | 'separateAudio' | null>(null)
  const [progress, setProgress] = useState(0)
  const [feedback, setFeedback] = useState<{
    level: 'warning' | 'error'
    message: string
    retryPreview?: boolean
  } | null>(null)
  const [failedImports, setFailedImports] = useState<string[]>([])
  const [history, setHistory] = useState<{
    present: VideoEditDocument
    past: VideoEditDocument[]
    future: VideoEditDocument[]
  }>({ present: doc, past: [], future: [] })
  const job = useRef<AbortController | null>(null)
  const jobBasis = useRef<{
    doc: VideoEditDocument
    sources: { id: string; url: string }[]
  } | null>(null)
  const missing = doc.clips.some(
    (c) =>
      c.kind !== 'text' && !sources.some((s) => s.id === c.source.id && s.url === c.source.url),
  )
  useLayoutEffect(() => {
    const basis = jobBasis.current
    if (
      job.current &&
      basis &&
      (readOnly ||
        basis.doc !== doc ||
        basis.sources.some(
          (source) => !sources.some((item) => item.id === source.id && item.url === source.url),
        ))
    )
      job.current.abort()
  }, [doc, sources, readOnly])
  useEffect(
    () => () => {
      job.current?.abort()
    },
    [],
  )
  const stop = useCallback(() => setPlaying(false), [])
  const previewError = useCallback(
    () =>
      setFeedback({
        level: 'error',
        message: t('videoEditor.mediaError'),
        retryPreview: true,
      }),
    [t],
  )
  const write = (next: VideoEditDocument, preservePlayback = false) => {
    if (readOnly) return
    onChange(next)
    if (!preservePlayback) setPlaying(false)
    setTime((current) => Math.min(current, previewDuration(next)))
  }
  const commitEdit = (next: VideoEditDocument) => {
    if (readOnly || job.current || next === doc) return
    const subtitleCount = next.clips.filter(isSubtitle).length
    if (subtitleCount > MAX_SUBTITLES && subtitleCount > doc.clips.filter(isSubtitle).length) {
      setFeedback({
        level: 'warning',
        message: t('videoEditor.subtitleLimit', { count: MAX_SUBTITLES }),
      })
      return
    }
    const draft = {
      ...next,
      importedSources: [...new Set([...rememberedSources(doc), ...rememberedSources(next)])],
    }
    const normalized = normalizeEdit(draft, linking ? { previous: doc, linked } : undefined)
    if (linking && linkedTrackCollision(draft, normalized)) {
      setFeedback({
        level: 'warning',
        message: t('videoEditor.linkCollision'),
      })
      return
    }
    if (feedback?.level === 'warning') setFeedback(null)
    setHistory((h) => ({
      present: normalized,
      past: [...(h.present === doc ? h.past : []), doc].slice(-50),
      future: [],
    }))
    write(normalized, next.clips === doc.clips && next.tracks !== doc.tracks)
    return normalized
  }
  const commit = (next: VideoEditDocument) => {
    commitEdit(next)
  }
  const selectionFor = (clip?: EditClip) =>
    clip && !selectedIds.includes(clip.id) ? [clip.id] : selectedIds
  const removeClips = (clip?: EditClip) => {
    const ids = new Set(selectionFor(clip))
    if (!ids.size || readOnly || busy) return
    commit({ ...doc, clips: doc.clips.filter((item) => !ids.has(item.id)) })
    setSelected(null)
  }
  const copyClip = (clip?: EditClip, cut = false) => {
    const ids = selectionFor(clip)
    if (!ids.length) return
    setCopied(copyTimelineClips(doc, ids, linking ? linked : undefined))
    if (cut) removeClips(clip)
  }
  const pasteClip = (at = time, asOverlay = false, source?: EditClip) => {
    if (busy || readOnly) return
    if (asOverlay && source?.kind === 'video') {
      const id = crypto.randomUUID()
      commit({
        ...doc,
        clips: [
          ...doc.clips,
          {
            ...source,
            id,
            start: at,
            overlay: true,
            trackId: id,
            transition: undefined,
            gapBefore: undefined,
            transform: { x: 0.75, y: 0.25, scale: 0.4 },
          },
        ],
      })
      setSelected(id)
      return
    }
    if (!copied) return
    const next = pasteTimelineClips(doc, copied, at, linking ? linked : undefined)
    commit(next.doc)
    setSelection([...next.ids.values()])
  }
  const undo = () => {
    if (readOnly || history.present !== doc || !history.past.length || busy) return
    const next = {
      ...history.past.at(-1)!,
      importedSources: rememberedSources(doc),
    }
    setHistory({
      present: next,
      past: history.past.slice(0, -1),
      future: [doc, ...history.future],
    })
    write(next)
  }
  const redo = () => {
    if (readOnly || history.present !== doc || !history.future.length || busy) return
    const next = {
      ...history.future[0],
      importedSources: rememberedSources(doc),
    }
    setHistory({
      present: next,
      past: [...history.past, doc],
      future: history.future.slice(1),
    })
    write(next)
  }
  const updateClip = (clip: EditClip) => {
    commit(clip.kind === 'text' ? updateEditClip(doc, clip) : updateMediaClips(doc, [clip]))
  }
  const probeAudio = services.probeAudio
  const audioSourceClip =
    !readOnly && probeAudio
      ? doc.clips.find(
          (clip): clip is MediaClip =>
            clip.id === selected &&
            clip.kind === 'video' &&
            clip.source.kind === 'video' &&
            sources.some(
              (source) => source.id === clip.source.id && source.url === clip.source.url,
            ) &&
            !clip.muted,
        )
      : undefined
  const mutedVideo = doc.clips.find(
    (clip): clip is MediaClip =>
      clip.id === selected && clip.kind === 'video' && clip.source.kind === 'video' && clip.muted,
  )
  const toggleAudioSeparation = () => {
    if (!mutedVideo) return separateAudio()
    // 还原仅重新打开视频内嵌原声，独立音轨上的编辑继续保留。
    updateClip({ ...mutedVideo, muted: false })
  }
  const separateAudio = async () => {
    if (job.current || !audioSourceClip || !probeAudio) return
    const {
      id,
      source,
      start,
      in: sourceIn,
      out,
      speed,
      volume,
      fadeIn,
      fadeOut,
      fadeRange,
    } = audioSourceClip
    const controller = new AbortController()
    job.current = controller
    jobBasis.current = { doc, sources: [{ id: source.id, url: source.url }] }
    setBusy('separateAudio')
    setFeedback(null)
    setPlaying(false)
    try {
      const hasAudio = await probeAudio(source.url, controller.signal)
      controller.signal.throwIfAborted()
      if (!hasAudio) {
        setFeedback({
          level: 'warning',
          message: t('videoEditor.separateAudioMissing'),
        })
        return
      }
      const audio: MediaClip = {
        id: crypto.randomUUID(),
        kind: 'audio',
        audioSeparatedFrom: id,
        source,
        start,
        in: sourceIn,
        out,
        speed,
        volume,
        muted: false,
        fadeIn,
        fadeOut,
        fadeRange,
      }
      job.current = null
      jobBasis.current = null
      setBusy(null)
      commit({
        ...doc,
        clips: [
          ...doc.clips.map((clip) => (clip.id === id ? { ...audioSourceClip, muted: true } : clip)),
          audio,
        ],
      })
      setSelection((current) => (current.length === 1 && current[0] === id ? [audio.id] : current))
    } catch {
      if (!controller.signal.aborted)
        setFeedback({
          level: 'error',
          message: t('videoEditor.separateAudioError'),
        })
    } finally {
      if (job.current === controller) {
        job.current = null
        jobBasis.current = null
        setBusy(null)
      }
    }
  }
  const failedTargets = useRef(new Map<string, MediaPlacement>())
  const addSource = async (id: string, automatic = false, target?: MediaPlacement) => {
    if (job.current || readOnly) return
    const source = sources.find((s) => s.id === id)
    if (!source?.url) return
    const controller = new AbortController()
    const key = sourceKey(source.id, source.url)
    job.current = controller
    jobBasis.current = { doc, sources: [{ id: source.id, url: source.url }] }
    setBusy('import')
    if (!automatic) setFeedback(null)
    setPlaying(false)
    try {
      const media = await (services.loadSource ?? loadEditSource)(
        {
          id: source.id,
          label: source.label,
          url: source.url,
          kind: source.kind,
        },
        controller.signal,
      )
      controller.signal.throwIfAborted()
      const clip: EditClip = {
        id: crypto.randomUUID(),
        kind: media.kind === 'audio' ? 'audio' : 'video',
        source: media,
        start: media.kind === 'audio' && !automatic ? time : 0,
        in: 0,
        out: media.duration,
        speed: 1,
        volume: 1,
        muted: false,
        fadeIn: 0,
        fadeOut: 0,
      }
      job.current = null
      const result = commitEdit(insertMedia(doc, clip, target))
      if (!result) return
      failedTargets.current.delete(key)
      if (target) setTime(result.clips.find((item) => item.id === clip.id)!.start)
      setFailedImports((failed) => failed.filter((item) => item !== key))
      if (
        !failedImports.some(
          (item) =>
            item !== key && sources.some((source) => sourceKey(source.id, source.url) === item),
        )
      )
        setFeedback(null)
      setSelected(clip.id)
    } catch {
      if (target) failedTargets.current.set(key, target)
      setFailedImports((failed) => [...new Set([...failed, key])])
      if (!controller.signal.aborted)
        setFeedback({ level: 'error', message: t('videoEditor.mediaError') })
    } finally {
      if (job.current === controller) job.current = null
      setBusy(null)
    }
  }
  const placeSource = useConnectedSources({
    doc,
    sources,
    autoImport,
    disabled: Boolean(busy) || readOnly,
    addSource: (id, target) => addSource(id, !target, target),
  })
  const exportVideo = async (
    destination = 'download',
    settings: VideoEditorExportSettings = {
      resolution: doc.resolution ?? 1080,
      format: 'mp4',
    },
  ) => {
    if (job.current || readOnly || missing || !onExport) return
    const controller = new AbortController()
    job.current = controller
    jobBasis.current = {
      doc,
      sources: doc.clips.flatMap((c) =>
        c.kind === 'text' ? [] : [{ id: c.source.id, url: c.source.url }],
      ),
    }
    setBusy('export')
    setProgress(0)
    setFeedback(null)
    setPlaying(false)
    try {
      const result = await onExport({
        document: doc,
        settings,
        destination,
        signal: controller.signal,
        onProgress: setProgress,
      })
      controller.signal.throwIfAborted()
      setProgress(100)
      return result ?? destination
    } catch {
      if (!controller.signal.aborted)
        setFeedback({ level: 'error', message: t('videoEditor.exportError') })
    } finally {
      if (job.current === controller) job.current = null
      setBusy(null)
    }
  }
  const cancel = useCallback(() => job.current?.abort(), [])
  const remembered = new Set(rememberedSources(doc))
  const retrySource = sources.find((source) => {
    const key = sourceKey(source.id, source.url)
    return failedImports.includes(key) && !remembered.has(key)
  })
  return {
    doc,
    sources,
    selected,
    selectedIds,
    setSelection,
    removeClips,
    setSelected,
    time,
    seekRequest,
    setTime,
    reportTime,
    recordPlaybackFrame,
    getPlaybackTime,
    playing,
    setPlaying,
    stop,
    previewError,
    clearError: () => setFeedback(null),
    busy,
    progress,
    feedback,
    error: feedback?.message ?? null,
    canRetryImport: Boolean(retrySource),
    retryImport: () =>
      retrySource &&
      addSource(
        retrySource.id,
        false,
        failedTargets.current.get(sourceKey(retrySource.id, retrySource.url)),
      ),
    missing,
    readOnly,
    canExport: Boolean(onExport),
    supportsAudioSeparation: Boolean(probeAudio),
    canSeparateAudio: Boolean(audioSourceClip && !busy),
    separateAudio,
    canRestoreAudio: Boolean(mutedVideo && !busy && !readOnly),
    toggleAudioSeparation,
    commit,
    updateClip,
    addSource,
    placeSource,
    exportVideo,
    undo,
    redo,
    canUndo: history.present === doc && history.past.length > 0,
    linking,
    setLinking,
    linked,
    setLinked,
    copyClip,
    pasteClip,
    copyColor: (id: string) => setCopied(copyTimelineClips(doc, [id])),
    canPaste: Boolean(copied),
    canRedo: history.present === doc && history.future.length > 0,
    cancel,
  }
}
