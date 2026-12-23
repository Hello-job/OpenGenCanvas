import { FormSelect } from '@/components/ui/form-select'
import { offerMessages as m } from '@/i18n/messages/channel-offers'
import { modelSaveError } from '../../services/model-admin'
import { useAppConfirmation } from '@openmera/ui/hooks/use-app-confirmation'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { Checkbox } from '@openmera/ui/components/ui/beui/checkbox'
import { AdminDisclosure, AdminField, AdminFieldGroup } from '@/pages/admin/components/form-fields'
import { modelFlow as f } from '@/i18n/messages/model-flow'
import { FormError } from '@openmera/ui/components/ui/form-error'
import {
  EditorDialog,
  EditorCancel,
  EditorFooter,
  EditorBody,
} from '@/pages/admin/components/editor-dialog'
import { Input } from '@/components/ui/beui/input'
import { PrimaryButton } from '@openmera/ui/components/ui/button'
import { getRouteApi } from '@tanstack/react-router'
import { useId, useState, type FormEvent } from 'react'
import type { Connection, ConnectionPreset, Template, Published, ModelInput } from '../../types'
import { defaultChatConfig } from '../../constants/chat-models'
import { ChatModelSettings } from './chat-model-settings'
import { AdminModelPicker } from './admin-model-picker'
import { connectionPreset } from '../../utils/workspace'
import type { DiscoveryKind } from '../../utils/channel-discovery'

import { buildCustomMedia, customMediaDraft } from '../../utils/custom-media'
import { CustomMediaSettings } from './custom-media-settings'
import { DraftModelTrial } from '@/pages/admin/model-trials/components/draft-model-trial'
import { ParameterSetting } from '../parameter-setting'

function same(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b)
}
export function ModelEditor({
  model,
  connection,
  templates,
  publishedModels,
  connections,
  presets,
  discoveredId,
  discoveredKind,
  busy,
  writable,
  close,
  reload,
  save,
}: {
  model?: Published
  connection: Connection
  templates: Template[]
  publishedModels: Published[]
  connections: Connection[]
  presets: ConnectionPreset[]
  discoveredId?: string
  discoveredKind?: DiscoveryKind
  busy: boolean
  writable: boolean
  close: () => void
  reload: () => Promise<void>
  save: (input: ModelInput) => Promise<void>
}) {
  const confirmAction = useAppConfirmation()
  const { user } = getRouteApi('/_admin').useRouteContext()

  const initial = {
    connectionId: connection.id,
    templateId: model?.templateId ?? '',
    name: model?.name ?? '',
    enabled: model?.enabled ?? false,
    gatewayModelId: model?.gatewayModelId ?? '',
    overrides: model?.overrides ?? {},
    upstreamModel: model?.upstreamModel ?? '',
    variants: JSON.stringify(model?.upstreamVariants ?? [], null, 2),
    media: customMediaDraft(model?.customMedia),
    chatConfig: model?.chatConfig ?? defaultChatConfig,
  }
  const formId = useId()
  const [draft, setDraft] = useState(initial)
  const [choice, setChoice] = useState('')
  const [error, setError] = useState('')
  const [saveBlocked, setSaveBlocked] = useState(false)
  const [trialBusy, setTrialBusy] = useState(false)
  const [trialPending, setTrialPending] = useState(false)
  const dirty = !same(draft, initial)
  const template = templates.find((item) => item.id === draft.templateId) ?? model?.boundTemplate
  const compatible = templates.filter(
    (item) =>
      item.kind === 'chat' ||
      item.provider === connection.provider ||
      (connection.provider === 'openai-compatible' && item.provider === 'apimart'),
  )
  const chat = draft.templateId === 'openai-compatible:chat'
  const channel = connectionPreset(connection, presets)
  const existing = publishedModels.filter((item) => item.connectionId === draft.connectionId)
  const chatTemplate = compatible.find((item) => item.kind === 'chat')
  const chatPresets = (channel?.chatPresets ?? []).filter(
    (item) => !existing.some((row) => row.upstreamModel === item.id),
  )
  const choices = [
    ...(chatTemplate
      ? [{ id: 'custom', name: '自定义推理 · Chat Completions', kind: 'chat' }]
      : []),
    { id: 'chat-image', name: '自定义图片 · Chat Completions', kind: 'image' },
    { id: 'manifest-image', name: m.manifestImage, kind: 'image' },
    { id: 'manifest-video', name: m.manifestVideo, kind: 'video' },
    { id: 'custom:image', name: '自定义图片 · APIMart 兼容', kind: 'image' },
    { id: 'custom:video', name: '自定义视频 · APIMart 兼容', kind: 'video' },
    { id: 'custom:audio', name: '自定义音频 · 声明式协议', kind: 'audio' },
    ...chatPresets
      .filter((item) => !discoveredId || item.id === discoveredId)
      .map((item) => ({ ...item, id: 'chat:' + item.id, kind: 'chat', upstreamModel: item.id })),
    ...compatible
      .filter(
        (item) =>
          item.kind !== 'chat' &&
          (!discoveredId || item.upstreamModel === discoveredId) &&
          !existing.some((row) => row.templateId === item.id),
      )
      .map((item) => ({ ...item, unavailable: !item.canGenerate })),
  ].filter((item) => !discoveredKind || item.kind === discoveredKind)
  const mediaKind = draft.templateId.startsWith('custom:') ? draft.templateId.split(':')[1] : ''
  const selected = !!template || !!mediaKind
  const identities = Array.from(
    new Map(
      publishedModels
        .filter(
          (row) =>
            row.gatewayModelId &&
            row.connectionId !== connection.id &&
            (row.boundTemplate ?? templates.find((t) => t.id === row.templateId))?.kind ===
              (mediaKind || template?.kind),
        )
        .map((row) => [row.gatewayModelId, row]),
    ).values(),
  )
  const fixedAvatar = draft.templateId === 'vidu:s2-avatar'
  const unavailable = template && template.kind !== 'chat' && !template.canGenerate
  const enableError = !connection.enabled
    ? '连接已停用'
    : unavailable
      ? template.unavailableReason || '模型协议待适配'
      : ''
  async function changeSelection(id: string) {
    if (
      ((choice && draft.gatewayModelId) ||
        draft.variants !== '[]' ||
        Object.keys(draft.overrides).length ||
        (mediaKind && !same(draft.media, customMediaDraft()))) &&
      !(await confirmAction(m.reset))
    )
      return
    const preset = chatPresets.find((item) => 'chat:' + item.id === id)
    const next =
      id === 'custom' || preset ? chatTemplate : compatible.find((item) => item.id === id)
    setChoice(id)
    const media = customMediaDraft()
    media.upstreamModel = discoveredId ?? ''
    if (id === 'chat-image') {
      media.protocol = 'chat-image'
      media.promptLimit = '10000'
    }
    if (id === 'manifest-image') {
      media.manifest = JSON.stringify(
        {
          version: 1,
          submitPath: '/images/generations',
          modelField: 'model',
          promptField: 'prompt',
          resultPath: 'data.0.url',
        },
        null,
        2,
      )
    }
    if (id.startsWith('manifest-')) {
      media.protocol = 'manifest'
      id = id.replace('manifest-', 'custom:')
    }
    if (id === 'custom:audio') {
      media.protocol = 'manifest'
      media.audioMode = 'tts'
    }
    const profile = connection.provider === 'gemini' ? 'gemini-native-v1' : channel?.chatProfile
    if (!saveBlocked) setError('')
    setDraft({
      connectionId: connection.id,
      templateId:
        id === 'chat-image' ? 'custom:image' : id.startsWith('custom:') ? id : (next?.id ?? ''),
      media,
      variants: '[]',
      gatewayModelId: '',
      name: preset?.name ?? discoveredId ?? (id === 'custom' ? '' : (next?.name ?? '')),
      upstreamModel: preset?.id ?? discoveredId ?? '',
      chatConfig:
        preset?.config ??
        (profile
          ? {
              ...defaultChatConfig,
              compatibilityProfile: profile,
              maxTokensField: 'max_completion_tokens',
            }
          : defaultChatConfig),
      enabled: false,
      overrides: {},
    })
  }

  function modelInput(enabled: boolean): ModelInput {
    const customMedia = mediaKind ? buildCustomMedia(draft.media) : undefined
    const { upstreamModel, chatConfig, media: _media, variants, ...common } = draft
    let upstreamVariants: ModelInput['upstreamVariants']
    if (!chat) {
      try {
        upstreamVariants = fixedAvatar ? [] : JSON.parse(variants || '[]')
        if (!Array.isArray(upstreamVariants)) throw new Error()
      } catch {
        throw new Error('上游型号映射必须是 JSON 数组')
      }
    }
    return {
      ...common,
      ...(upstreamVariants ? { upstreamVariants } : {}),
      ...(customMedia ? { customMedia } : {}),
      enabled,
      ...(chat ? { upstreamModel, chatConfig } : {}),
      version: model?.version ?? 0,
    }
  }

  const locked = busy || trialBusy || trialPending
  const disabled = locked || !writable || saveBlocked || !selected
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (disabled) return
    setError('')
    const draftOnly = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'save'
    const enabled = model ? draft.enabled : !draftOnly
    if (enabled && enableError && !model?.enabled) {
      setError(enableError)
      return
    }
    if (
      enabled &&
      chat &&
      (!draft.chatConfig.contextWindow ||
        !draft.chatConfig.maxOutputTokens ||
        !draft.chatConfig.capabilitySource.trim())
    ) {
      setError('启用前请填写上下文窗口、输出上限和能力依据')
      return
    }
    try {
      const input = modelInput(enabled)
      await persist(input)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : f.incomplete)
    }
  }

  async function persist(input: ModelInput) {
    setError('')
    try {
      if (
        model?.affectedModels?.length &&
        !(await confirmAction({
          title: '保存修改？',
          description: '受影响的前台模型　' + model.affectedModels.join('、'),
          confirmLabel: '保存',
          cancelLabel: '取消',
        }))
      )
        return
      await save(input)
    } catch (cause) {
      const failure = modelSaveError(cause, !!model)
      setError(failure.message)
      setSaveBlocked(failure.blocked)
    }
  }
  return (
    <EditorDialog
      title={(model ? '编辑模型' : '添加模型') + ' · ' + connection.name}
      dirty={dirty || trialPending}
      busy={busy || trialBusy}
      close={close}
    >
      <EditorBody>
        <form id={formId} method="post" onSubmit={(event) => void submit(event)}>
          <fieldset disabled={locked} className="min-w-0 [&_input]:w-full [&_input]:text-sm">
            {!model && (
              <div className="mb-6">
                <p className="mb-3 text-sm text-muted-foreground">{f.select}</p>
                <AdminModelPicker
                  choices={choices}
                  filterKinds={!discoveredKind}
                  value={choice}
                  disabled={busy || !writable}
                  onSelect={(id) => void changeSelection(id)}
                />
              </div>
            )}
            <div
              className={
                chat && !model && choice === 'custom' ? 'grid gap-x-4 sm:grid-cols-2' : undefined
              }
            >
              {(model || selected) && (
                <AdminField>
                  显示名称
                  <Input
                    name="modelName"
                    required
                    maxLength={100}
                    value={draft.name}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, name: event.target.value }))
                    }
                  />
                </AdminField>
              )}
              {chat && !model && choice === 'custom' && (
                <AdminField>
                  上游模型 ID
                  <Input
                    name="upstreamModel"
                    required
                    maxLength={256}
                    value={draft.upstreamModel}
                    spellCheck={false}
                    autoCapitalize="none"
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        upstreamModel: event.target.value,
                      }))
                    }
                  />
                </AdminField>
              )}
            </div>
            {selected && identities.length > 0 && (
              <AdminField>
                {f.identity}
                <FormSelect
                  aria-label={f.identity}
                  value={draft.gatewayModelId || 'new'}
                  onValueChange={(value) => {
                    const parent = identities.find((row) => row.gatewayModelId === value)
                    setDraft((prev) => ({
                      ...prev,
                      gatewayModelId: parent?.gatewayModelId ?? '',
                      name: parent?.name ?? prev.name,
                      ...(!model && chat && parent?.chatConfig
                        ? {
                            chatConfig: parent.chatConfig,
                            upstreamModel: prev.upstreamModel || parent.upstreamModel || '',
                          }
                        : {}),
                    }))
                  }}
                >
                  {!model?.gatewayModelId && <option value="new">{f.newIdentity}</option>}
                  {model?.gatewayModelId &&
                    !identities.some((row) => row.gatewayModelId === model.gatewayModelId) && (
                      <option value={model.gatewayModelId}>{model.name}</option>
                    )}
                  {identities.map((row) => (
                    <option key={row.gatewayModelId} value={row.gatewayModelId}>
                      {row.name} ·{' '}
                      {row.upstreamModel || row.customMedia?.upstreamModel || row.templateId} ·{' '}
                      {connections.find((c) => c.id === row.connectionId)?.name}
                    </option>
                  ))}
                </FormSelect>
              </AdminField>
            )}
            {mediaKind && (
              <CustomMediaSettings
                draft={draft.media}
                saved={!!model}
                copies={
                  draft.media.protocol === 'chat-image'
                    ? []
                    : publishedModels.filter(
                        (m) =>
                          m.customMedia &&
                          m.customMedia.protocol !== 'chat-image' &&
                          m.templateId.startsWith(`custom:${mediaKind}:`),
                      )
                }
                change={(media) => setDraft((d) => ({ ...d, media }))}
              />
            )}
            {selected && !chat && !fixedAvatar && (
              <AdminDisclosure title={m.mapping}>
                <AdminField>
                  规格对应上游型号（JSON）
                  <textarea
                    rows={5}
                    spellCheck={false}
                    value={draft.variants}
                    title={'示例 [{"when":{"resolution":"4K"},"upstreamModel":"model-4k"}]'}
                    className="rounded-[var(--radius-control)] border border-line bg-field p-2 font-mono text-sm"
                    onChange={(e) => setDraft({ ...draft, variants: e.target.value })}
                  />
                </AdminField>
              </AdminDisclosure>
            )}
            {selected && enableError && (
              <p className="mb-5 text-warning" role="status">
                {enableError}
              </p>
            )}
            {model && (
              <Checkbox
                className="mb-6 min-h-8 [&_button]:size-3.5 [&_svg]:size-3.5"
                label="启用模型"
                checked={draft.enabled}
                disabled={!!enableError && !draft.enabled}
                onCheckedChange={(checked) => {
                  setDraft((current) => ({ ...current, enabled: checked }))
                }}
              />
            )}
            {template && !mediaKind && (
              <AdminFieldGroup title={chat ? '推理配置' : '模型参数'}>
                {template?.kind === 'chat' ? (
                  <>
                    {(model || choice !== 'custom') && (
                      <AdminField>
                        上游模型 ID
                        <Input readOnly value={draft.upstreamModel} />
                      </AdminField>
                    )}
                    <ChatModelSettings
                      value={draft.chatConfig}
                      enabled={draft.enabled}
                      onChange={(chatConfig) => setDraft((d) => ({ ...d, chatConfig }))}
                    />
                  </>
                ) : (
                  <>
                    <dl className="grid grid-cols-[100px_1fr] gap-3 pb-6 text-sm [overflow-wrap:anywhere] [&_dd]:m-0 [&_dt]:text-muted-foreground">
                      <dt>请求协议</dt>
                      <dd>{template?.adapter}</dd>
                      <dt>上游模型 ID</dt>
                      <dd>{template?.upstreamModel}</dd>
                    </dl>
                    {template?.fields.map((field) => (
                      <ParameterSetting
                        key={field.key}
                        field={field}
                        override={draft.overrides[field.key]}
                        change={(override) =>
                          setDraft((d) => ({
                            ...d,
                            overrides: { ...d.overrides, [field.key]: override },
                          }))
                        }
                      />
                    ))}
                    <Button
                      variant="ghost"
                      size="sm"
                      type="button"
                      onClick={() => setDraft((d) => ({ ...d, overrides: {} }))}
                    >
                      恢复模板设置
                    </Button>
                  </>
                )}
              </AdminFieldGroup>
            )}
          </fieldset>
        </form>
        {!model && selected && connection.enabled && !unavailable && writable && (
          <DraftModelTrial
            actor={user.id}
            version={connection.version}
            kind={mediaKind || template?.kind || ''}
            draftKey={JSON.stringify(draft)}
            chatImages={
              chat &&
              draft.chatConfig.supportsImages &&
              draft.chatConfig.compatibilityProfile !== 'gemini-native-v1'
            }
            chatTools={chat && draft.chatConfig.compatibilityProfile !== 'gemini-native-v1'}
            getModel={() => modelInput(false)}
            updateBusy={setTrialBusy}
            updatePending={setTrialPending}
          />
        )}
      </EditorBody>
      {error && (
        <div className="px-4 pb-3 sm:px-8">
          <FormError>{error}</FormError>
        </div>
      )}
      <EditorFooter>
        <EditorCancel disabled={busy || trialBusy} />
        {model && saveBlocked ? (
          <PrimaryButton
            type="button"
            disabled={busy}
            onClick={async () => {
              if (!dirty || (await confirmAction('放弃当前修改并读取最新配置？')))
                void reload().then(
                  () => {
                    setDraft(initial)
                    setSaveBlocked(false)
                    setError('')
                  },
                  (cause) => setError(cause instanceof Error ? cause.message : '重新载入失败'),
                )
            }}
          >
            读取最新配置
          </PrimaryButton>
        ) : model ? (
          <PrimaryButton
            form={formId}
            type="submit"
            disabled={disabled || !dirty || (draft.enabled && !connection.enabled)}
          >
            {busy ? '保存中…' : '保存'}
          </PrimaryButton>
        ) : (
          <>
            <Button
              form={formId}
              type="submit"
              value="save"
              variant="secondary"
              disabled={disabled}
            >
              {m.draft}
            </Button>
            <PrimaryButton
              form={formId}
              type="submit"
              value="enable"
              disabled={disabled || !!enableError}
            >
              {busy ? f.saving : f.enableGateway}
            </PrimaryButton>
          </>
        )}
      </EditorFooter>
    </EditorDialog>
  )
}
