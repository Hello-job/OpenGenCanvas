import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import type { ToolWorkspaceProps } from '../../tools/workspace-context'
import { ProductionDialog, useProductionTool, downloadBlob } from './dialog'
import { joinClips, clipDuration, isStill, type Clip } from '../../../editor/video/timeline'
import type { CanvasNode } from '../../../editor/document'
function segment(n: CanvasNode): Clip[] {
  const asset = n.data.result
  return asset && (asset.contentType === 'video/mp4' || isStill(asset))
    ? [
        {
          id: crypto.randomUUID(),
          asset,
          name: n.name,
          start: 0,
          end: asset.contentType === 'video/mp4' ? (asset.durationMs ?? 0) / 1000 : 3,
          mute: false,
        },
      ]
    : []
}
export default function Timeline(props: ToolWorkspaceProps) {
  const tool = useProductionTool(props)
  const [doc] = useState(() => tool.editor.read())
  const captions = doc.nodes.filter((n) => n.type === 'text' && n.data.text.startsWith('WEBVTT'))
  const project = tool.node?.data.authoring?.timeline
  const [clips, setClips] = useState<Clip[]>(() => {
    if (project?.length)
      return project.flatMap((entry) => {
        const source = doc.nodes.find((n) => n.data.result?.id === entry.assetId)
        const voice = doc.nodes.find(
          (n) => n.type === 'audio' && n.data.result?.id === entry.audioId,
        )?.data.result
        if (!source || (entry.audioId && !voice)) return []
        return segment(source).map((item) => ({
          ...item,
          start: entry.start,
          end: entry.end,
          mute: entry.mute,
          voice,
        }))
      })
    const sources = doc.edges
      .filter((e) => e.target === props.nodeId && !e.derived)
      .sort((a, b) => a.order - b.order)
      .flatMap((e) => doc.nodes.filter((n) => n.id === e.source))
    return [...sources, ...(tool.node ? [tool.node] : [])].flatMap(segment)
  })
  const [index, setIndex] = useState(0),
    [status, setStatus] = useState(''),
    [preview, setPreview] = useState(false)
  const player = useRef<HTMLVideoElement>(null)
  const selected = clips[index]
  const [missing] = useState(!!project?.length && project.length !== clips.length)
  const voice = useRef<HTMLAudioElement>(null)
  function saveProject() {
    tool.check()
    const entries = clips.map((clip) => {
      clipDuration(clip)
      return {
        assetId: clip.asset.id,
        audioId: clip.voice?.id,
        start: clip.start,
        end: clip.end,
        mute: clip.mute,
      }
    })
    if (entries.length > 30 || clips.reduce((sum, c) => sum + clipDuration(c), 0) > 600)
      throw new Error('本地剪辑最多 30 段，合计 10 分钟')
    tool.editor.commands.setAuthoring(props.nodeId, { timeline: entries })
  }
  const { setError } = tool
  const next = useCallback(() => {
    if (!preview) return
    if (index + 1 < clips.length) setIndex(index + 1)
    else setPreview(false)
  }, [preview, index, clips.length])
  useEffect(() => {
    if (!selected || !preview) return
    const { current: audio } = voice
    if (audio && !selected.mute) {
      audio.currentTime = 0
      void audio.play().catch(() => setError('配音预览失败'))
    }
    const timer = isStill(selected.asset)
      ? setTimeout(next, Math.max(40, (selected.end - selected.start) * 1000))
      : undefined
    return () => {
      clearTimeout(timer)
      audio?.pause()
    }
  }, [selected, preview, setError, next])

  function update(patch: Partial<Clip>) {
    setClips((items) => items.map((clip, i) => (i === index ? { ...clip, ...patch } : clip)))
  }
  function move(step: number) {
    const copy = [...clips],
      to = index + step
    if (to < 0 || to >= copy.length) return
    copy.splice(to, 0, ...copy.splice(index, 1))
    setIndex(to)
    setClips(copy)
  }

  function render(toCanvas: boolean) {
    setPreview(false)
    void tool.run(async (signal) => {
      tool.check()
      const video = await joinClips(clips, signal, setStatus)
      if (toCanvas) {
        saveProject()
        await tool.output(video, '剪辑成片')
      } else downloadBlob(video, 'timeline.mp4')
    })
  }
  return (
    <ProductionDialog {...tool.dialog} title="视频剪辑">
      <fieldset disabled={tool.dialog.busy} className="space-y-3">
        {missing && (
          <p role="alert">部分原素材已移出画布，仅载入可用片段。保存工程会覆盖原有编排。</p>
        )}
        {selected?.voice && (
          <audio
            key={selected.id}
            ref={voice}
            src={selected.voice.url}
            muted={selected.mute}
            preload="auto"
          >
            <track
              kind="captions"
              label={captions[0]?.name ?? '字幕'}
              src={
                'data:text/vtt;charset=utf-8,' +
                encodeURIComponent(captions[0]?.data.text ?? 'WEBVTT\n\n')
              }
            />
          </audio>
        )}
        {selected && isStill(selected.asset) && (
          <img
            className="mx-auto max-h-[46vh] w-full rounded-control bg-black object-contain"
            alt={selected.name}
            src={selected.asset.url}
          />
        )}
        {selected?.asset.contentType === 'video/mp4' && (
          <video
            key={selected.id}
            ref={player}
            className="mx-auto max-h-[46vh] w-full rounded-control bg-black"
            src={selected.asset.url}
            controls
            muted={selected.mute || !!selected.voice}
            playsInline
            onLoadedMetadata={(e) => {
              const el = e.currentTarget
              if (!selected.end) update({ end: el.duration })
              el.currentTime = selected.start
              if (preview) void el.play().catch(() => setPreview(false))
            }}
            onTimeUpdate={(e) => {
              if (preview && selected.end && e.currentTarget.currentTime >= selected.end) {
                e.currentTarget.pause()
                next()
              }
            }}
            onEnded={next}
          >
            <track
              kind="captions"
              label={captions[0]?.name ?? '字幕'}
              src={
                'data:text/vtt;charset=utf-8,' +
                encodeURIComponent(captions[0]?.data.text ?? 'WEBVTT\n\n')
              }
            />
          </video>
        )}
        <div className="flex gap-1 overflow-x-auto rounded-control bg-field p-2">
          {clips.map((clip, i) => (
            <button
              key={clip.id}
              className={
                'shrink-0 rounded-control border p-2 text-left ' +
                (index === i ? 'border-selection' : 'border-line')
              }
              style={{ width: Math.min(320, Math.max(100, (clip.end - clip.start) * 15)) }}
              onClick={() => {
                setPreview(false)
                setIndex(i)
              }}
            >
              <span className="block truncate">
                {i + 1} · {clip.name}
              </span>
              {(clip.end - clip.start).toFixed(2)} 秒
            </button>
          ))}
        </div>
        {selected && (
          <div className="flex flex-wrap items-center gap-2">
            {(['start', 'end'] as const).map((key) => (
              <label key={key}>
                {key === 'start' ? '入点' : '出点'}{' '}
                <input
                  className="h-8 w-24 rounded-control bg-field px-2"
                  type="number"
                  step={0.1}
                  min={0}
                  value={selected[key]}
                  onChange={(e) => {
                    update({ [key]: +e.target.value })
                    if (player.current) player.current.currentTime = +e.target.value
                  }}
                />
              </label>
            ))}
            <select
              aria-label="片段音轨"
              className="h-8 max-w-44 rounded-control bg-field"
              value={selected.voice?.id ?? ''}
              onChange={(e) => {
                setPreview(false)
                update({
                  voice: doc.nodes.find(
                    (n) => n.type === 'audio' && n.data.result?.id === e.target.value,
                  )?.data.result,
                  mute: false,
                })
              }}
            >
              <option value="">{isStill(selected.asset) ? '无音轨' : '原始音轨'}</option>
              {doc.nodes
                .filter((n) => n.type === 'audio' && n.data.result)
                .map((n) => (
                  <option key={n.id} value={n.data.result!.id}>
                    {n.name}
                  </option>
                ))}
            </select>
            <label>
              <input
                type="checkbox"
                checked={selected.mute}
                onChange={(e) => update({ mute: e.target.checked })}
              />{' '}
              静音
            </label>
            <Button variant="ghost" className="h-8" onClick={() => move(-1)} disabled={!index}>
              前移
            </Button>
            <Button
              variant="ghost"
              className="h-8"
              onClick={() => move(1)}
              disabled={index === clips.length - 1}
            >
              后移
            </Button>
            <Button
              variant="ghost"
              className="h-8"
              onClick={() => {
                setClips(clips.filter((_, i) => i !== index))
                setIndex(Math.max(0, index - 1))
              }}
            >
              移除
            </Button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="追加视频或图片"
            value=""
            className="h-8 max-w-48 rounded-control bg-field"
            onChange={(e) => {
              const n = doc.nodes.find((n) => n.id === e.target.value)
              if (n) {
                setClips([...clips, ...segment(n)])
                setIndex(clips.length)
              }
            }}
          >
            <option value="" disabled>
              添加画布视频或图片
            </option>
            {doc.nodes
              .filter((n) => n.data.result && (n.type === 'video' || isStill(n.data.result)))
              .map((n) => (
                <option value={n.id} key={n.id}>
                  {n.name}
                </option>
              ))}
          </select>
          <span>合计 {clips.reduce((sum, c) => sum + c.end - c.start, 0).toFixed(2)} 秒</span>
          <Button
            className="h-8"
            variant="ghost"
            disabled={!selected}
            onClick={() => {
              if (preview) {
                setPreview(false)
                player.current?.pause()
                return
              }
              setPreview(true)
              setIndex(0)
              if (!index && player.current) {
                player.current.currentTime = selected.start
                void player.current.play()
              }
            }}
          >
            {preview ? '停止预览' : '连续预览'}
          </Button>
          <Button
            className="h-8"
            disabled={!clips.length}
            variant="ghost"
            onClick={() =>
              void tool.run(async () => {
                saveProject()
              })
            }
          >
            保存工程
          </Button>
          <Button
            className="h-8"
            disabled={!clips.length}
            variant="ghost"
            onClick={() => render(false)}
          >
            导出 MP4
          </Button>
          <Button className="h-8" disabled={!clips.length} onClick={() => render(true)}>
            保存到画布
          </Button>
        </div>
      </fieldset>
      {tool.dialog.busy && <p role="status">{status}</p>}
    </ProductionDialog>
  )
}
