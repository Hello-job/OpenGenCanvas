import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useState, useRef, useEffect } from 'react'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { useStore } from 'zustand'
import { Check, Pencil, Play, Star, Trash2, X } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { useCanvasEditor } from '@/pages/canvas/components/context'
import { useAudioVoices } from '@/hooks/use-audio-voices'
import {
  favoriteAudioVoice,
  previewAudioVoice,
  removeAudioVoice,
  renameAudioVoice,
} from '@/services/api/audio-voices'
import { VoiceCloneForm } from './voice-clone-form'
import { cn } from '@opengencanvas/ui/lib/utils'
import { apiErrorMessage, APIError } from '@opengencanvas/client/services/api/auth'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import type { AudioVoice, VoicePreviewInput } from '@/types/audio-voices'

const statusName: Record<AudioVoice['status'], string> = {
  queued: '排队中',
  uploading: '上传中',
  cloning: '克隆中',
  ready: '',
  failed: '克隆失败',
  uncertain: '结果待确认',
}
export function VoiceLibrary({ node, model }: { node: CanvasNode; model: ModelTemplate }) {
  const confirmAction = useAppConfirmation()
  const editor = useCanvasEditor()
  const writable = useStore(editor.session, (s) => s.writable)
  const team = useStore(editor.session, (s) => s.scopeId?.startsWith('team:') === true)
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'all' | 'favorites' | 'mine' | 'clone'>('all')
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(50)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<AudioVoice>()
  const [name, setName] = useState('')
  const [listening, setListening] = useState<string>()
  const [playAttempt, setPlayAttempt] = useState(0)
  const player = useRef<HTMLAudioElement>(null)
  const playRequested = useRef(false)
  const previews = useRef(new Map<string, VoicePreviewInput>())
  const query = useAudioVoices(editor, model.id, open)
  const voices = (query.data?.voices ?? []).filter((voice) => !team || voice.kind === 'system')
  const selected = voices.find(
    (v) =>
      v.id === node.data.audio?.voiceId ||
      (!node.data.audio?.voiceId &&
        (v.parameterValue
          ? v.parameterValue === node.data.generation?.parameters.voice
          : v.default)),
  )
  const matches = voices.filter(
    (v) =>
      (tab !== 'favorites' || v.favorite) &&
      (tab !== 'mine' || v.kind === 'clone') &&
      v.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  )
  const active = voices.find((v) => v.id === listening)
  const previewURL = active?.preview?.result?.url
  useEffect(() => {
    const audio = player.current
    if (!open || !audio) return
    if (playRequested.current) {
      playRequested.current = false
      audio.currentTime = 0
      void audio.play().catch(() => setError('请点击播放器开始试听'))
    }
    return () => audio.pause()
  }, [open, previewURL, playAttempt])
  const act = async (action: () => Promise<unknown>, done?: () => void) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
      done?.()
      await query.refetch({ throwOnError: true })
    } catch (value) {
      setError(value instanceof Error ? value.message : '操作失败，请重试')
      if (value instanceof APIError && value.status === 409) await query.refetch()
    } finally {
      setBusy(false)
    }
  }
  const preview = (voice: AudioVoice) => {
    if (team) return
    setError('')
    playRequested.current = true
    setPlayAttempt((value) => value + 1)
    setListening(voice.id)
    if (voice.preview?.status === 'succeeded') return
    if (
      voice.preview &&
      ['queued', 'submitting', 'processing', 'saving', 'uncertain'].includes(voice.preview.status)
    )
      return
    if (
      voice.preview?.status === 'failed' &&
      previews.current.get(voice.id)?.requestId === voice.preview.requestId
    )
      previews.current.delete(voice.id)
    let input = previews.current.get(voice.id)
    if (!input) {
      input = {
        requestId: crypto.randomUUID(),
        modelId: model.id,
        templateRevision: model.revision,
        voiceId: voice.id,
      }
      previews.current.set(voice.id, input)
    }
    void act(async () => {
      const task = await previewAudioVoice(input)
      if (task.status === 'failed') previews.current.delete(voice.id)
    })
  }
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(value) => {
        if (!busy) {
          setOpen(value)
          if (!value) {
            setListening(undefined)
            setEditing(undefined)
          }
        }
      }}
    >
      <Dialog.Trigger asChild>
        <Button size="sm" variant="ghost" className="max-w-52 truncate" aria-label="音色库">
          {selected?.name ?? (node.data.audio?.voiceId ? '已选音色' : '音色库')}
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[120] bg-black/50" />
        <Dialog.Content
          aria-describedby={undefined}

          className="nodrag nowheel fixed top-1/2 left-1/2 z-[121] flex max-h-[min(720px,calc(100dvh-32px))] w-[560px] max-w-[calc(100vw-24px)] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 rounded-[var(--radius-dialog)] border border-border bg-popover p-4 text-sm text-foreground shadow-panel"
          onKeyDown={(e) => e.stopPropagation()}
          onEscapeKeyDown={(e) => {
            if (busy) e.preventDefault()
          }}
          onPointerDownOutside={(e) => {
            if (busy) e.preventDefault()
          }}
        >
          <div className="flex items-center justify-between">
            <Dialog.Title>音色库</Dialog.Title>
            <Dialog.Close asChild>
              <Button size="icon" variant="ghost" disabled={busy} aria-label="关闭音色库">
                <X className="size-3.5" />
              </Button>
            </Dialog.Close>
          </div>
          <div className="flex flex-wrap gap-1" aria-label="音色筛选">
            {(
              [
                ['all', '全部'],
                ['favorites', '收藏'],
                ['mine', '我的'],
                ...(model.supportsVoiceCloning ? [['clone', '克隆']] : []),
              ] as [typeof tab, string][]
            )
              .filter(([value]) => !team || value === 'all' || value === 'favorites')
              .map(([value, label]) => (
                <Button
                  key={value}
                  size="sm"
                  variant={tab === value ? 'secondary' : 'ghost'}
                  disabled={busy}
                  aria-pressed={tab === value}
                  onClick={() => {
                    setTab(value)
                    setLimit(50)
                    setEditing(undefined)
                    setError('')
                  }}
                >
                  {label}
                </Button>
              ))}
          </div>
          {tab === 'clone' ? (
            <VoiceCloneForm
              model={model}
              busyChanged={setBusy}
              done={() => {
                setBusy(false)
                setTab('mine')
                void query.refetch()
              }}
            />
          ) : (
            <>
              <Input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  setLimit(50)
                }}
                placeholder="搜索音色"
                aria-label="搜索音色"
              />
              {query.isError && (
                <Alert className="flex items-center justify-between gap-2">
                  <span>{query.error.message}</span>
                  <Button size="sm" variant="ghost" onClick={() => void query.refetch()}>
                    重试
                  </Button>
                </Alert>
              )}
              {query.isPending && <p role="status">读取中…</p>}
              <div className="min-h-20 overflow-y-auto overscroll-contain">
                {matches.slice(0, limit).map((voice) => (
                  <div
                    key={voice.id}
                    className={cn(
                      'flex flex-col gap-2 border-b border-contrast/5 py-2 last:border-0',
                      selected?.id === voice.id && 'text-contrast',
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-1 [&_button]:shrink-0">
                      <span
                        className="min-w-0 flex-1 truncate max-sm:basis-full max-sm:py-1"
                        title={voice.name}
                      >
                        {voice.name}
                      </span>
                      {voice.status !== 'ready' && (
                        <Tooltip
                          content={voice.errorCode ? apiErrorMessage(voice.errorCode) : null}
                        >
                          <span className="text-muted-foreground">{statusName[voice.status]}</span>
                        </Tooltip>
                      )}
                      {voice.kind === 'clone' && !voice.firstUsedAt && voice.status === 'ready' && (
                        <Tooltip content="首次生成需在创建后 7 天内完成，否则供应商会清理音色。试听按语音生成计费。">
                          <span className="text-muted-foreground">待首次使用</span>
                        </Tooltip>
                      )}
                      <Tooltip
                        content={voice.preview?.result ? '试听' : '生成试听会按语音生成计费'}
                      >
                        <Button
                          size={voice.preview?.result ? 'icon' : 'sm'}
                          variant="ghost"
                          disabled={team || busy || voice.status !== 'ready'}
                          aria-label={`${voice.preview?.result ? '试听' : '生成试听（计费）'} ${voice.name}`}
                          onClick={() => preview(voice)}
                        >
                          <Play className="size-3.5" />
                          {!voice.preview?.result && '生成试听（计费）'}
                        </Button>
                      </Tooltip>
                      <Button
                        size="icon"
                        variant="ghost"
                        disabled={busy}
                        aria-label={`收藏 ${voice.name}`}
                        aria-pressed={voice.favorite}
                        onClick={() =>
                          void act(() => favoriteAudioVoice(voice.id, !voice.favorite))
                        }
                      >
                        <Star className={cn('size-3.5', voice.favorite && 'fill-current')} />
                      </Button>
                      {voice.kind === 'clone' && (
                        <>
                          <Button
                            size="icon"
                            variant="ghost"
                            disabled={busy}
                            aria-label={`重命名 ${voice.name}`}
                            onClick={() => {
                              setEditing(voice)
                              setName(voice.name)
                            }}
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            disabled={busy}
                            aria-label={`移除 ${voice.name}`}
                            onClick={async () => {
                              if (
                                !(await confirmAction({
                                  title: `移除「${voice.name}」？`,
                                  description: '已有音频仍保留。',
                                  confirmLabel: '移除',
                                  destructive: true,
                                }))
                              )
                                return
                              await act(
                                () => removeAudioVoice(voice),
                                () =>
                                  setEditing((current) =>
                                    current?.id === voice.id ? undefined : current,
                                  ),
                              )
                            }}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!writable || busy || voice.status !== 'ready'}
                        aria-label={`使用音色 ${voice.name}`}
                        onClick={() => {
                          editor.commands.setAudioVoice(node.id, voice, model.id)
                          setOpen(false)
                        }}
                      >
                        {selected?.id === voice.id ? <Check className="size-3.5" /> : '使用'}
                      </Button>
                    </div>
                    {editing?.id === voice.id && (
                      <form
                        className="flex gap-2"
                        onSubmit={(e) => {
                          e.preventDefault()
                          void act(
                            () => renameAudioVoice(editing, name),
                            () => setEditing(undefined),
                          )
                        }}
                      >
                        <Input
                          aria-label="新音色名称"
                          value={name}
                          maxLength={100}
                          disabled={busy}
                          onChange={(e) => setName(e.target.value)}
                        />
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy || !name.trim()}
                          type="submit"
                        >
                          保存
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => setEditing(undefined)}
                        >
                          取消
                        </Button>
                      </form>
                    )}
                  </div>
                ))}
                {!query.isPending && !query.isError && matches.length === 0 && (
                  <p className="py-6 text-center text-muted-foreground">暂无音色</p>
                )}
                {matches.length > limit && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="mt-2 w-full"
                    onClick={() => setLimit((value) => value + 50)}
                  >
                    更多音色
                  </Button>
                )}
              </div>
              {active && (
                <div className="border-t border-border pt-3">
                  {active.preview?.result ? (
                    // oxlint-disable-next-line jsx-a11y/media-has-caption -- Fixed preview reads the text declared in the server preview contract; native playback stays accessible.
                    <audio
                      ref={player}
                      onError={() => setError('试听音频读取失败，请重新打开')}
                      key={active.preview.result.id}
                      controls
                      className="h-10 w-full"
                      src={active.preview.result.url}
                      aria-label={`音色试听 ${active.name}`}
                    />
                  ) : (
                    <p role="status">
                      {active.preview?.status === 'failed'
                        ? apiErrorMessage(active.preview.errorCode)
                        : active.preview?.status === 'uncertain'
                          ? '试听结果待确认，不会自动重发'
                          : '试听生成中…'}
                    </p>
                  )}
                </div>
              )}
            </>
          )}
          {error && <FormError>{error}</FormError>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
