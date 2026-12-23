import { modelFlow as flow } from '@/i18n/messages/model-flow'
import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Info } from 'lucide-react'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { Checkbox } from '@openmera/ui/components/ui/beui/checkbox'
import { Tooltip } from '@openmera/ui/components/ui/beui/tooltip'
import { PrimaryButton } from '@openmera/ui/components/ui/button'
import { ModelIcon } from '@openmera/ui/components/icons/model-icon'
import { ErrorToast } from '@openmera/ui/components/ui/toast-provider'
import { FormError } from '@openmera/ui/components/ui/form-error'
import { FormSelect } from '@/components/ui/form-select'
import { AdminSearch } from '@/pages/admin/components/list-layout'
import {
  EditorBody,
  EditorDialog,
  EditorFooter,
  EditorCancel,
} from '@/pages/admin/components/editor-dialog'
import { ModelEditor } from '../directory/model-editor'
import { connectionPreset } from '../../utils/workspace'
import {
  discoveredKind,
  discoveryKindLabels,
  manualDiscoveryKinds,
  type DiscoveryKind,
  type DiscoveryModel,
} from '../../utils/channel-discovery'
import { defaultChatConfig } from '../../constants/chat-models'
import {
  discoverChannelModels,
  importChannelModels,
  modelSaveError,
  saveModel,
} from '../../services/model-admin'
import type { useModelAdmin } from '../../hooks/use-model-admin'
import type { Connection, ModelInput } from '../../types'

type ModelAdmin = ReturnType<typeof useModelAdmin>

function DiscoveryMetadata({ model }: { model: DiscoveryModel }) {
  const defaults = model.defaultParameters
  const options = model.options
  const rows = [
    ['能力', model.modelType],
    ['端点', model.supportedEndpointTypes?.join('、')],
    ['默认宽高比', defaults?.aspectRatio],
    ['默认时长', defaults?.durationSeconds],
    ['默认分辨率', defaults?.resolution],
    ['宽高比', options?.aspectRatio?.map((v) => v.label || v.value).join('、')],
    ['时长', options?.durationSeconds?.map((v) => v.label || v.value).join('、')],
    ['分辨率', options?.resolution?.map((v) => v.label || v.value).join('、')],
    [
      '参考图',
      model.supportsImages === undefined ? undefined : model.supportsImages ? '支持' : '不支持',
    ],
    ['参考图下限', model.minImages],
    ['参考图上限', model.maxImages],
  ].filter(([, value]) => value !== undefined && value !== '')
  if (!rows.length) return null
  return (
    <Tooltip
      content={
        <dl className="grid max-w-72 grid-cols-[auto_1fr] gap-x-2 gap-y-1 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt>{label}</dt>
              <dd className="break-all">{value}</dd>
            </div>
          ))}
        </dl>
      }
    >
      <Button size="icon" variant="ghost" aria-label={`${model.id} 上游能力`}>
        <Info className="size-3.5" />
      </Button>
    </Tooltip>
  )
}

export function ChannelDiscovery({
  connection,
  admin,
}: {
  connection: Connection
  admin: ModelAdmin
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [manual, setManual] = useState<{ id: string; kind: DiscoveryKind }>()
  const [protocol, setProtocol] = useState<'openai' | 'gemini'>(
    connection.provider === 'gemini' ? 'gemini' : 'openai',
  )
  const [selection, setSelection] = useState(new Map<string, string>())
  const [failure, setFailure] = useState({ message: '', blocked: false })
  const directory = useMutation({
    mutationFn: () => discoverChannelModels(connection.id, protocol),
    retry: false,
    onSuccess: () => {
      setSearch('')
      setSelection(new Map())
      setFailure({ message: '', blocked: false })
      setOpen(true)
    },
  })
  const writable = admin.writable
  const templates = admin.query.data?.templates ?? []
  const presets = admin.query.data?.connectionPresets ?? []
  const published = (admin.query.data?.models ?? []).filter(
    (row) => row.connectionId === connection.id,
  )
  const chatPresets = connectionPreset(connection, presets)?.chatPresets ?? []
  const mediaTemplates = templates.filter(
    (t) =>
      t.kind !== 'chat' &&
      (t.provider === connection.provider ||
        (connection.provider === 'openai-compatible' && t.provider === 'apimart')),
  )
  const templateIDs = new Set(published.map((row) => row.templateId))
  const savedKinds = new Map<string, Set<string>>()
  const templatesById = new Map(templates.map((template) => [template.id, template]))
  const chatTemplate = templates.find(
    (template) =>
      template.kind === 'chat' && connection.provider !== 'gemini' && protocol !== 'gemini',
  )
  for (const row of published) {
    const definition = templatesById.get(row.templateId) ?? row.boundTemplate
    const id = row.upstreamModel ?? row.customMedia?.upstreamModel ?? definition?.upstreamModel
    if (id && definition) {
      const kinds = savedKinds.get(id) ?? new Set<string>()
      kinds.add(definition.kind)
      savedKinds.set(id, kinds)
    }
  }
  const discovered: DiscoveryModel[] =
    directory.data?.items ?? directory.data?.models.map((id) => ({ id })) ?? []
  const term = search.trim().toLowerCase()
  const filtered = discovered.filter(({ id, displayName }) =>
    [id, displayName].some((value) => value?.toLowerCase().includes(term)),
  )
  function choose(id: string, template: string) {
    const next = new Map(selection)
    if (template) next.set(id, template)
    else next.delete(id)
    setSelection(next)
    setFailure({ message: '', blocked: false })
  }
  async function importSelected() {
    if (!writable || !selection.size || failure.blocked) return
    const models = Array.from(selection, ([id, templateId]): ModelInput => {
      const preset = chatPresets.find((item) => item.id === id)
      const template = templatesById.get(templateId)
      return {
        connectionId: connection.id,
        version: 0,
        enabled: false,
        templateId,
        name: template?.kind === 'chat' ? (preset?.name ?? id) : (template?.name ?? id),
        ...(template?.kind === 'chat'
          ? { upstreamModel: id, chatConfig: preset?.config ?? defaultChatConfig }
          : {}),
      }
    })
    try {
      await admin.mutate(() => importChannelModels(connection, models), {
        editorHandlesError: true,
      })
      setSelection(new Map())
      setOpen(false)
    } catch (cause) {
      setFailure(modelSaveError(cause, true))
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {connection.provider === 'openai-compatible' && (
        <FormSelect
          aria-label="模型目录协议"
          className="w-40"
          value={protocol}
          disabled={!writable || !connection.enabled || directory.isPending}
          onValueChange={(value) => setProtocol(value === 'gemini' ? 'gemini' : 'openai')}
        >
          <option value="openai">OpenAI 兼容</option>
          <option value="gemini">Gemini 原生</option>
        </FormSelect>
      )}
      <Button
        variant="secondary"
        size="sm"
        disabled={!writable || !connection.enabled || directory.isPending}
        onClick={() => directory.mutate()}
      >
        {directory.isPending ? '读取中…' : '获取模型'}
      </Button>
      {open && !manual && (
        <EditorDialog
          title={`${connection.name} · ${discovered.length} 个模型`}
          size="lg"
          className="h-auto max-h-[80dvh]"
          dirty={selection.size > 0}
          busy={admin.busy}
          close={() => setOpen(false)}
        >
          <EditorBody className="grid gap-3">
            <p className="text-sm text-muted-foreground">{flow.importHint}</p>
            <AdminSearch
              aria-label="搜索获取的模型"
              placeholder="搜索模型"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <ul className="divide-y divide-admin-line">
              {filtered.map((entry) => {
                const { id, displayName } = entry
                const matching = mediaTemplates.filter((t) => t.upstreamModel === id)
                const kind = discoveredKind(entry, matching)
                const media = matching.filter((t) => !kind || t.kind === kind)
                const saved = savedKinds.get(id) ?? new Set<string>()
                const manualKinds = manualDiscoveryKinds(kind, saved)
                const options = [
                  ...media,
                  ...(chatTemplate && (!kind || kind === 'chat') ? [chatTemplate] : []),
                ]
                const available = options.filter((t) =>
                  t.kind === 'chat' ? !saved.has('chat') : !templateIDs.has(t.id),
                )
                const suggestion =
                  media.length === 1 && available.includes(media[0])
                    ? media[0]
                    : chatTemplate &&
                        available.includes(chatTemplate) &&
                        chatPresets.some((preset) => preset.id === id)
                      ? chatTemplate
                      : undefined
                const selected = selection.get(id)
                return (
                  <li
                    key={id}
                    className="grid min-w-0 items-center gap-3 py-2 sm:grid-cols-[minmax(0,1fr)_14rem]"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Checkbox
                        aria-label={`选择 ${id}`}
                        checked={!!selected}
                        disabled={!writable || failure.blocked || (!suggestion && !selected)}
                        onCheckedChange={(checked) =>
                          choose(id, checked ? (suggestion?.id ?? '') : '')
                        }
                      />
                      <ModelIcon model={{ name: id, upstreamModel: id, kind: kind ?? 'model' }} />
                      <span className="min-w-0 break-all">
                        {displayName || id}
                        {displayName && displayName !== id && (
                          <span className="block text-muted-foreground">{id}</span>
                        )}
                      </span>
                      <DiscoveryMetadata model={entry} />
                    </span>
                    <FormSelect
                      aria-label={`${id} 导入协议`}
                      value={selected ?? ''}
                      disabled={
                        !writable || failure.blocked || (!available.length && !manualKinds.length)
                      }
                      onValueChange={(value) => {
                        const manualKind = manualKinds.find((item) => value === 'configure:' + item)
                        if (manualKind && !selection.size) setManual({ id, kind: manualKind })
                        else if (!value || available.some((item) => item.id === value))
                          choose(id, value)
                      }}
                    >
                      <option value="">
                        {kind === 'embedding'
                          ? '暂不支持'
                          : !available.length && !manualKinds.length
                            ? '已添加'
                            : suggestion
                              ? '推荐 · ' +
                                (suggestion.kind === 'chat' ? 'Chat Completions' : suggestion.name)
                              : '选择导入方式'}
                      </option>
                      {options.map((t) => (
                        <option key={t.id} value={t.id} disabled={!available.includes(t)}>
                          {t.kind === 'chat' ? '推理 · Chat Completions' : t.name}
                          {available.includes(t) ? '' : '（已添加）'}
                        </option>
                      ))}
                      {manualKinds.map((value) => (
                        <option
                          key={value}
                          value={'configure:' + value}
                          disabled={selection.size > 0}
                        >
                          {discoveryKindLabels[value]} · 手动配置
                        </option>
                      ))}
                    </FormSelect>
                  </li>
                )
              })}
            </ul>
            <FormError>{failure.message}</FormError>
          </EditorBody>
          <EditorFooter>
            <EditorCancel disabled={admin.busy} />
            <PrimaryButton
              disabled={!writable || !selection.size || selection.size > 100 || failure.blocked}
              onClick={() => void importSelected()}
            >
              {flow.imported}（{selection.size} / 100）
            </PrimaryButton>
          </EditorFooter>
        </EditorDialog>
      )}
      {manual && (
        <ModelEditor
          discoveredId={manual.id}
          discoveredKind={manual.kind}
          connection={connection}
          templates={templates}
          presets={presets}
          connections={admin.query.data?.connections ?? []}
          publishedModels={admin.query.data?.models ?? []}
          busy={admin.busy}
          writable={writable}
          close={() => setManual(undefined)}
          reload={async () => {
            await admin.query.refetch()
          }}
          save={async (input) => {
            await admin.mutate(() => saveModel(undefined, input), {
              editorHandlesError: true,
            })
            setManual(undefined)
            setOpen(false)
          }}
        />
      )}
      <ErrorToast
        key={directory.submittedAt}
        message={directory.error && `${connection.name} 获取模型失败：${directory.error.message}`}
      />
    </div>
  )
}
