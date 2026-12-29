import { useState, useEffect, useRef } from 'react'
import { useBlocker, useNavigate, useSearch } from '@tanstack/react-router'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useVideoInput } from '@/lib/media/hooks/use-video-input'
import { useVideoToolSubmission } from '@/lib/video-tool'
import { VideoEntryDialog } from '@/pages/tools/video-generator'
import { ToolCatalog } from '@/pages/tools/catalog'
import type { VideoAsset, VideoToolReuse } from '@/types/video-tool'
import { cutVideoSelection } from '@/lib/video-tool/selection-edit'
import type { MediaTrimRange } from '@/lib/media/trim-range'
import { uploadVideoReference } from '@/lib/video-tool/services/video-tool'
import { RetakeRangeDialog } from './retake-range-dialog'
import { RetakeComposer, restoreRetakeReferences, type RetakeReference } from './retake-composer'
import type { GenerationSettings } from '@opengencanvas/client/lib/models/parameters'
import { videoToolReuseSettings } from '@/lib/video-tool/generation'
import { RetakeResult } from './retake-result'
import { MediaToolDialog } from '@/components/platform/media-tool-dialog'

export function VideoRetakeWorkspace({
  scopeId,
  userId,
  job,
  writable,
  onBusyChange,
}: {
  scopeId: string
  userId: string
  job?: string
  writable: boolean
  onBusyChange: (busy: boolean) => void
}) {
  const navigate = useNavigate()
  const category = useSearch({ strict: false, select: (s) => s.category }) ?? '精选'
  const [source, setSource] = useState<VideoAsset>()
  const [clip, setClip] = useState<VideoAsset>()
  const [range, setRange] = useState<MediaTrimRange>([0, 4])
  const [edited, setEdited] = useState(false)
  const [settings, setSettings] = useState<GenerationSettings>()
  const [references, setReferences] = useState<RetakeReference[]>([])
  const [prompt, setPrompt] = useState('')
  const [error, setError] = useState('')
  const [cutting, setCutting] = useState(false)
  const [refBusy, setRefBusy] = useState(false)
  const operation = useRef<AbortController | null>(null)
  const cachedCut = useRef<
    { key: string; requestId: string; blob?: Blob; asset?: VideoAsset } | undefined
  >(undefined)
  const handled = useRef('')
  const submission = useVideoToolSubmission(userId, scopeId, 'retake')
  function openJob(id?: string) {
    void navigate({
      to: '/tools/video-generator',
      search: { scopeId, category, workflow: 'retake', job: id },
      replace: true,
      ignoreBlocker: true,
    })
  }
  useEffect(() => {
    if (submission.result && handled.current !== submission.result.id) {
      handled.current = submission.result.id
      void navigate({
        to: '/tools/video-generator',
        search: { scopeId, category, workflow: 'retake', job: submission.result.id },
        replace: true,
        ignoreBlocker: true,
      })
    }
  }, [scopeId, category, navigate, submission.result])
  function choose(v?: VideoAsset) {
    setSource(v)
    setClip(undefined)
    setRange([0, Math.min(4, (v?.durationMs ?? 0) / 1000)])
    setEdited(false)
    setSettings(undefined)
    setReferences([])
    setPrompt('')
    setError('')
    cachedCut.current = undefined
  }
  const upload = useVideoInput(scopeId, choose)
  const busy = upload.busy || cutting || submission.busy || refBusy
  useBlocker({ shouldBlockFn: () => busy, enableBeforeUnload: () => busy })
  useEffect(() => {
    onBusyChange(busy)
    return () => onBusyChange(false)
  }, [busy, onBusyChange])
  useEffect(() => () => operation.current?.abort(), [])
  function leave() {
    void navigate({ to: '/ai-tools', search: { scopeId, category } })
  }
  async function next() {
    if (!source || !writable || operation.current) return
    const controller = new AbortController()
    operation.current = controller
    setCutting(true)
    setError('')
    const key = [source.id, ...range].join(':')
    if (cachedCut.current?.key !== key) cachedCut.current = { key, requestId: crypto.randomUUID() }
    const work = cachedCut.current
    try {
      if (!work.asset) {
        work.blob ??= await cutVideoSelection(source, range, controller.signal)
        controller.signal.throwIfAborted()
        work.asset = await uploadVideoReference(scopeId, work.requestId, work.blob)
        work.blob = undefined
      }
      controller.signal.throwIfAborted()
      setClip(work.asset)
      setEdited(true)
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : '片段截取失败')
    } finally {
      operation.current = null
      if (!controller.signal.aborted) setCutting(false)
    }
  }
  function restore(input: VideoToolReuse) {
    const r = input.task.retake,
      original = input.retakeSource,
      video = input.videoReferences[0]
    if (!original || !r || !video) return
    const bounds: MediaTrimRange = [r.startMs / 1000, r.endMs / 1000]
    cachedCut.current = {
      key: [original.id, ...bounds].join(':'),
      requestId: crypto.randomUUID(),
      asset: video,
    }
    setSource(original)
    setRange(bounds)
    setClip(video)
    const restored = restoreRetakeReferences(input)
    setPrompt(restored.prompt)
    setReferences(restored.references)
    setSettings(videoToolReuseSettings(input))
    setEdited(true)
    setError('')
    openJob()
  }
  if (!job && !submission.pending && !source)
    return (
      <VideoEntryDialog
        title="视频局部重拍"
        cover="/tool-covers/video-retake.webp"
        confirmSelection
        scopeId={scopeId}
        userId={userId}
        disabled={!writable}
        upload={upload}
        onPick={choose}
      />
    )
  return (
    <>
      <div inert className="px-5 py-8">
        <ToolCatalog category={category} scopeId={scopeId} />
      </div>
      {job ? (
        <RetakeResult
          key={job}
          job={job}
          scopeId={scopeId}
          userId={userId}
          writable={writable}
          close={leave}
          onEdit={restore}
        />
      ) : submission.pending ? (
        <MediaToolDialog title="核对重拍任务" close={leave} busy={submission.busy}>
          <FormError>{submission.error}</FormError>
          <Button
            variant="secondary"
            disabled={submission.busy}
            onClick={() => {
              if (submission.pending) void submission.reconcile(submission.pending)
            }}
          >
            核对任务
          </Button>
          {submission.retryable && (
            <Button
              disabled={!writable || submission.busy}
              onClick={() => {
                if (submission.pending) void submission.submit(submission.pending)
              }}
            >
              重试原请求
            </Button>
          )}
        </MediaToolDialog>
      ) : source && edited && clip ? (
        <RetakeComposer
          key={clip.id}
          source={source}
          clip={clip}
          range={range}
          scopeId={scopeId}
          userId={userId}
          writable={writable}
          busy={refBusy || submission.busy}
          onBusy={setRefBusy}
          prompt={prompt}
          setPrompt={setPrompt}
          settings={settings}
          setSettings={setSettings}
          references={references}
          setReferences={setReferences}
          submit={submission.submit}
          ready={submission.ready}
          error={submission.error}
          close={leave}
          back={() => setEdited(false)}
        />
      ) : (
        source && (
          <RetakeRangeDialog
            asset={source}
            range={range}
            onRange={(r) => {
              setRange(r)
              setError('')
              setReferences(
                references.filter(
                  (ref) => ref.time === undefined || (ref.time >= r[0] && ref.time < r[1]),
                ),
              )
            }}
            onNext={() => void next()}
            onDuration={(ms) => {
              setSource({ ...source, durationMs: ms })
              setRange([0, Math.min(4, ms / 1000)])
            }}
            onCancel={() => choose()}
            busy={cutting}
            error={error}
          />
        )
      )}
    </>
  )
}
