import { ModelSelectItem } from '@opengencanvas/ui/components/platform/tool-model-picker'
import { modelChoices } from '@opengencanvas/client/lib/models/parameters'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { useStore } from 'zustand'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { MessageScroller } from '@/components/ui/beui/message-scroller'
import { PromptInput } from '@/components/ui/beui/prompt-input'
import { Select, SelectContent, SelectTrigger } from '@opengencanvas/ui/components/ui/beui/select'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import { RunContent } from '@/pages/agent/components/run/run-content'
import { LoadingState } from '@/components/ui/beautiful-ui/loading-state'
import { publicText } from '@/pages/agent'
import type { StudioAgentController } from '@/pages/studio/hooks/use-studio-agent'
import { studioPrepared, studioMissingBuild } from '@/pages/studio/scene/prepared'
import { uploadStudioAsset } from '@/pages/studio/services/studios'
import type { StudioSession } from '@/pages/studio/store/studio-session'
import type { StudioAsset } from '@/types/studio'
import type { AgentRunDetail } from '@opengencanvas/client/types/agent'

export function StudioChat({
  session,
  agent,
  userId,
  attachments,
  setAttachments,
  canGenerate,
  onPreview,
  onExpandedChange,
}: {
  session: StudioSession
  agent: StudioAgentController
  userId: string
  attachments: StudioAsset[]
  setAttachments: Dispatch<SetStateAction<StudioAsset[]>>
  canGenerate: boolean
  onPreview: (turn: AgentRunDetail) => void
  onExpandedChange: (expanded: boolean) => void
}) {
  const [text, setText] = useState(''),
    [modelId, setModelId] = useState(''),
    [uploading, setUploading] = useState(false),
    [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null),
    composer = useRef<HTMLTextAreaElement>(null)
  const mode = useStore(session.store, (s) => s.mode),
    document = useStore(session.store, (s) => s.document),
    hydrated = useStore(session.store, (s) => s.hydrated),
    assets = useStore(session.store, (s) => s.assets)
  const models = agent.catalog.data?.models ?? [],
    current = models.find((model) => model.id === modelId) ?? models[0]
  const { options, selectedLabel } = modelChoices(models, current)
  const busy = !!agent.running || agent.sending || uploading,
    canSend =
      canGenerate &&
      hydrated &&
      agent.ready &&
      !busy &&
      !!current &&
      !!text.trim() &&
      !agent.unknown &&
      mode !== 'conflict'
  const imageUrl = (id: string) =>
    assets.find((asset) => asset.id === id && asset.contentType.startsWith('image/'))?.url
  function compose(value: string) {
    onExpandedChange(true)
    setText(value)
    composer.current?.focus()
  }
  function revise(turn: AgentRunDetail) {
    const user = turn.messages.find((message) => message.role === 'user')
    if (!user) return
    compose(publicText(user.content))
    const parts = Array.isArray(user.content.parts) ? user.content.parts : []
    const ids = parts
      .filter(
        (part): part is { type: string; assetId: string } =>
          typeof part === 'object' &&
          part !== null &&
          'type' in part &&
          part.type === 'image' &&
          'assetId' in part &&
          typeof part.assetId === 'string',
      )
      .map((part) => part.assetId)
    setAttachments(
      assets.filter((asset) => ids.includes(asset.id) && asset.contentType.startsWith('image/')),
    )
    setModelId(turn.run.modelId)
  }
  async function send() {
    if (!canSend || !current) return
    onExpandedChange(true)
    if (attachments.length && !current.supportsImages) {
      setError('当前模型不支持参考图，请切换支持图片的模型')
      return
    }
    const submitted = text,
      ids = attachments.map((asset) => asset.id)
    if (await agent.send(submitted, current.id, ids)) {
      setText((draft) => (draft === submitted ? '' : draft))
      setAttachments((items) => items.filter((asset) => !ids.includes(asset.id)))
      setError('')
    }
  }
  async function upload(file?: File) {
    if (!file || uploading) return
    setUploading(true)
    setError('')
    try {
      if (!/\.(png|jpe?g|webp)$/i.test(file.name)) throw new Error('请选择 PNG、JPEG 或 WebP 图片')
      if (attachments.length >= 4) throw new Error('最多附加 4 张参考图')
      const asset = await uploadStudioAsset(
        session.store.getState().projectId,
        file,
        crypto.randomUUID(),
      )
      session.addAsset(asset)
      setAttachments((items) => [...items, asset])
    } catch (e) {
      setError(e instanceof Error ? e.message : '上传失败')
    } finally {
      setUploading(false)
    }
  }
  const latest = agent.turns.at(-1)
  const prepared = latest ? studioPrepared(latest) : null
  const unapplied =
    latest &&
    prepared &&
    (!document.appliedRunIds?.includes(latest.run.id) ||
      studioMissingBuild(document, prepared, latest.run.id)) &&
    (!prepared.build || document.baseAssetId !== prepared.build.asset.id)
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <MessageScroller
        label="3D 场景对话记录"
        smooth={false}
        busy={!!agent.running || agent.sending}
        className="min-h-0 flex-1"
        viewportClassName="overscroll-contain px-4"
        contentClassName="pb-4"
      >
        {agent.turns.map((turn) => (
          <div key={turn.run.id} className="min-w-0">
            <RunContent
              detail={turn}
              userId={userId}
              disabled={busy || mode === 'conflict'}
              onRevise={() => revise(turn)}
              onReload={() => {
                void agent.refresh()
              }}
              onContinue={() => revise(turn)}
              onCompose={compose}
              imageUrl={imageUrl}
            />
          </div>
        ))}
        {agent.sending && !agent.running && <LoadingState label="提交中" />}
      </MessageScroller>
      <div className="shrink-0 p-3 text-sm">
        {(error ||
          agent.error ||
          agent.conversation.error ||
          agent.catalog.error ||
          !canGenerate) && (
          <FormError>
            {error ||
              agent.error ||
              agent.conversation.error?.message ||
              agent.catalog.error?.message ||
              '场景构建器不可用，AI 生成已暂停'}
          </FormError>
        )}
        {agent.unknown && (
          <div className="flex gap-2 px-4 py-2">
            <Button
              size="sm"
              variant="outline"
              disabled={agent.sending}
              onClick={() => {
                void agent.check()
              }}
            >
              核对状态
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={agent.sending}
              onClick={() => {
                void agent.retryOriginal()
              }}
            >
              重发原请求
            </Button>
          </div>
        )}
        {unapplied && (
          <div className="flex items-center justify-between gap-2 pb-2 text-warning">
            <span role="status">结果尚未应用</span>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy || mode === 'conflict'}
              onClick={() => onPreview(latest)}
            >
              处理结果
            </Button>
          </div>
        )}
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={(event) => {
            void upload(event.currentTarget.files?.[0])
            event.currentTarget.value = ''
          }}
        />
        <PromptInput
          submitVariant="brand"
          value={text}
          onValueChange={(value) => {
            setText(value)
            onExpandedChange(true)
          }}
          onSubmit={() => send()}
          inputRef={composer}
          aria-label="3D 场景提示词"
          placeholder="描述场景或修改…"
          maxLength={8000}
          minRows={2}
          maxRows={8}
          submitDisabled={!canSend}
          disabled={!hydrated || mode === 'conflict'}
          loading={!!agent.running || agent.sending}
          stopDisabled={agent.sending || !!agent.running?.run.stopRequested}
          onStop={() => {
            void agent
              .stop()
              .catch((e: unknown) => setError(e instanceof Error ? e.message : '停止失败'))
          }}
          className="w-full shrink-0 rounded-2xl border border-border bg-contrast/5 shadow-none focus-within:border-contrast/20"
          beforeInput={
            attachments.length ? (
              <div className="mb-2 flex flex-wrap gap-2">
                {attachments.map((asset) => (
                  <div className="relative" key={asset.id}>
                    <img
                      src={asset.url}
                      alt={asset.name}
                      className="size-14 rounded-lg object-cover"
                    />
                    <IconButton
                      aria-label={'移除 ' + asset.name}
                      className="absolute -top-2 -right-2 size-8 rounded-full bg-accent"
                      onClick={() =>
                        setAttachments((items) => items.filter((a) => a.id !== asset.id))
                      }
                    >
                      <X />
                    </IconButton>
                  </div>
                ))}
              </div>
            ) : undefined
          }
          leadingAction={
            <>
              <IconButton
                aria-label="添加参考图"
                disabled={busy || attachments.length >= 4}
                onClick={() => input.current?.click()}
              >
                <ImagePlus />
              </IconButton>
              <Select
                value={current?.id ?? ''}
                onValueChange={setModelId}
                disabled={busy || !models.length}
                className="min-w-0 flex-1"
              >
                <SelectTrigger
                  aria-label="场景模型"
                  className="border-0 bg-transparent text-contrast/55 light:text-muted-foreground"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <ModelIcon model={current} />
                    <span className="truncate">{selectedLabel || '选择模型'}</span>
                  </span>
                </SelectTrigger>
                <SelectContent className="z-[1500] max-h-64 overflow-auto">
                  {options.map((option) => (
                    <ModelSelectItem key={option.item.id} option={option} />
                  ))}
                </SelectContent>
              </Select>
            </>
          }
        />
      </div>
    </div>
  )
}
