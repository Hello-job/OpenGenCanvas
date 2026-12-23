import { PollFields } from './poll-fields'
import type { PollConfig } from '../../utils/manifest-poll'
import { UsageFields } from './usage-fields'
import { configMeters } from '@/pages/admin/metering/utils/program'
import { offerMessages as messages } from '@/i18n/messages/channel-offers'
import { Checkbox } from '@openmera/ui/components/ui/beui/checkbox'
import { Trash2 } from 'lucide-react'
import { Input } from '@/components/ui/beui/input'
import { FormSelect as Select } from '@/components/ui/form-select'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { AdminDisclosure, AdminFieldGroup, AdminField } from '@/pages/admin/components/form-fields'
import {
  customMediaDraft,
  newParameter,
  parameterValues,
  type CustomDraft,
} from '../../utils/custom-media'
import type { Published } from '../../types'

export function CustomMediaSettings({
  draft,
  saved,
  copies,
  change,
}: {
  draft: CustomDraft
  saved: boolean
  copies: Published[]
  change: (value: CustomDraft) => void
}) {
  const patch = (p: Partial<CustomDraft>) => change({ ...draft, ...p })
  const fields = draft.parameters
  function edit(id: string, updates: Partial<(typeof fields)[number]>) {
    patch({ parameters: fields.map((f) => (f.id === id ? { ...f, ...updates } : f)) })
  }
  return (
    <>
      {draft.protocol !== 'chat-image' && (
        <>
          <AdminField>
            媒体协议
            <Select
              aria-label="媒体协议"
              value={draft.protocol ?? 'apimart'}
              disabled={!!draft.audioMode}
              onValueChange={(v) => patch({ protocol: v === 'manifest' ? 'manifest' : 'apimart' })}
            >
              <option value="apimart">APIMart</option>
              <option value="manifest">声明式协议</option>
            </Select>
          </AdminField>
          {draft.protocol === 'manifest' && (
            <>
              {draft.audioMode && (
                <AdminField>
                  生成类型
                  <Select
                    aria-label="生成类型"
                    value={draft.audioMode}
                    onValueChange={(v) => patch({ audioMode: v as CustomDraft['audioMode'] })}
                  >
                    <option value="tts">语音</option>
                    <option value="music">音乐</option>
                    <option value="soundEffect">音效</option>
                  </Select>
                </AdminField>
              )}
              <ProtocolFields draft={draft} patch={patch} />
              <AdminDisclosure title={messages.advancedProtocol}>
                <AdminField>
                  协议定义
                  <textarea
                    rows={10}
                    spellCheck={false}
                    value={draft.manifest}
                    className="rounded-[var(--radius-control)] border border-line bg-field p-2 font-mono text-sm"
                    onChange={(e) => patch({ manifest: e.target.value })}
                  />
                </AdminField>
                <AdminField>
                  导入协议
                  <Input
                    type="file"
                    accept=".json,application/json"
                    onChange={(e) => {
                      const field = e.currentTarget,
                        file = field.files?.[0]
                      field.setCustomValidity('')
                      if (!file) return
                      if (file.size > 96000) {
                        field.setCustomValidity('协议文件过大')
                        field.reportValidity()
                        return
                      }
                      void file
                        .text()
                        .then((manifest) => patch({ manifest }))
                        .catch(() => {
                          field.setCustomValidity('无法读取协议文件')
                          field.reportValidity()
                        })
                    }}
                  />
                </AdminField>
              </AdminDisclosure>
            </>
          )}
        </>
      )}
      {!saved && copies.length > 0 && (
        <AdminField>
          复制规格
          <Select
            value=""
            aria-label="复制规格"
            onValueChange={(id) => {
              const config = copies.find((m) => m.id === id)?.customMedia
              if (config)
                change({
                  ...customMediaDraft(config),
                  upstreamModel: draft.upstreamModel,
                  source: draft.source,
                })
            }}
          >
            <option value="">选择已有模型</option>
            {copies.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} · {m.customMedia?.upstreamModel}
              </option>
            ))}
          </Select>
        </AdminField>
      )}
      <AdminField>
        上游模型 ID
        <Input
          required
          readOnly={saved}
          maxLength={256}
          value={draft.upstreamModel}
          onChange={(e) => patch({ upstreamModel: e.target.value })}
        />
      </AdminField>
      <AdminField>
        能力依据
        <Input
          required
          maxLength={1024}
          value={draft.source}
          placeholder="供应商文档或规格版本"
          onChange={(e) => patch({ source: e.target.value })}
        />
      </AdminField>
      <AdminField>
        提示词字符上限
        <Input
          required
          type="number"
          min={1}
          max={100000}
          value={draft.promptLimit}
          onChange={(e) => patch({ promptLimit: e.target.value })}
        />
      </AdminField>
      {draft.protocol !== 'chat-image' && (
        <>
          {fields.map((f) => (
            <div
              key={f.id}
              className="mb-4 grid grid-cols-2 gap-x-3 border-t border-admin-line pt-4"
            >
              <AdminField>
                参数名称
                <Input
                  required
                  maxLength={100}
                  value={f.label}
                  onChange={(e) => edit(f.id, { label: e.target.value })}
                />
              </AdminField>
              <AdminField>
                参数键
                <Input
                  required
                  pattern="[A-Za-z][A-Za-z0-9_]{0,63}"
                  value={f.key}
                  onChange={(e) => edit(f.id, { key: e.target.value })}
                />
              </AdminField>
              <AdminField>
                上游字段
                <Input
                  required
                  pattern="[A-Za-z][A-Za-z0-9_]{0,63}"
                  value={f.target}
                  onChange={(e) => edit(f.id, { target: e.target.value })}
                />
              </AdminField>
              <AdminField>
                可选值（逗号分隔）
                <Input
                  required
                  placeholder="720p, 1080p"
                  value={f.values}
                  onChange={(e) => {
                    const values = e.target.value
                    const options = parameterValues(values).map((v) => JSON.stringify(v))
                    edit(f.id, {
                      values,
                      default: options.includes(f.default) ? f.default : (options[0] ?? ''),
                    })
                  }}
                />
              </AdminField>
              <AdminField>
                默认值
                <Select
                  aria-label={`${f.label}默认值`}
                  value={f.default}
                  onValueChange={(v) => edit(f.id, { default: v })}
                >
                  {parameterValues(f.values).map((v) => (
                    <option key={JSON.stringify(v)} value={JSON.stringify(v)}>
                      {String(v)}
                    </option>
                  ))}
                </Select>
              </AdminField>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`删除参数 ${f.label}`}
                className="self-center justify-self-end"
                onClick={() => patch({ parameters: fields.filter((p) => p.id !== f.id) })}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          ))}
          <AdminField>
            添加规格参数
            <Select
              aria-label="添加规格参数"
              value=""
              onValueChange={(key) =>
                patch({ parameters: [...fields, newParameter(key === 'custom' ? '' : key)] })
              }
            >
              <option value="">选择参数</option>
              {Object.entries({
                resolution: '分辨率',
                ratio: '宽高比',
                duration: '时长（秒）',
                quality: '质量',
                custom: '自定义参数',
              })
                .filter(([key]) => !fields.some((f) => f.key === key))
                .map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
            </Select>
          </AdminField>
          <AdminFieldGroup title="联动规则与协议">
            <Checkbox
              className="mb-4"
              label="上游返回实际 Token 用量"
              checked={draft.reportsTokenUsage}
              onCheckedChange={(checked) => patch({ reportsTokenUsage: checked })}
            />
            <AdminDisclosure title="参数联动规则（JSON）">
              <textarea
                rows={5}
                spellCheck={false}
                value={draft.rules}
                placeholder={'[{"when":{"resolution":"1080p"},"allowed":{"duration":[5]}}]'}
                className="rounded-[var(--radius-control)] border border-line bg-field p-2 font-mono text-sm"
                onChange={(e) => patch({ rules: e.target.value })}
              />
            </AdminDisclosure>
            {!draft.audioMode && (
              <AdminField>
                参考图字段
                <Select
                  aria-label="参考图字段"
                  value={draft.imageField}
                  onValueChange={(imageField) =>
                    patch({ imageField, minImages: 0, maxImages: imageField ? 1 : 0 })
                  }
                >
                  <option value="">无参考图</option>
                  {['image_urls', 'image_url', 'first_frame_image'].map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </Select>
              </AdminField>
            )}
            {draft.imageField && (
              <div className="grid grid-cols-2 gap-3">
                <AdminField>
                  最少张数
                  <Input
                    type="number"
                    required
                    min={0}
                    max={draft.maxImages}
                    value={draft.minImages}
                    onChange={(e) => patch({ minImages: Number(e.target.value) })}
                  />
                </AdminField>
                <AdminField>
                  最多张数
                  <Input
                    type="number"
                    required
                    min={1}
                    max={draft.imageField === 'image_urls' ? 16 : 1}
                    value={draft.maxImages}
                    onChange={(e) => patch({ maxImages: Number(e.target.value) })}
                  />
                </AdminField>
              </div>
            )}
          </AdminFieldGroup>
        </>
      )}
    </>
  )
}

function ProtocolFields({
  draft,
  patch,
}: {
  draft: CustomDraft
  patch: (p: Partial<CustomDraft>) => void
}) {
  let spec: Record<string, unknown>
  try {
    spec = JSON.parse(draft.manifest)
    if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new Error()
  } catch {
    return (
      <p role="alert" className="text-sm text-warning">
        {messages.invalidManifest}
      </p>
    )
  }
  function field(key: keyof typeof messages.fields) {
    const value = spec[key]
    return (
      <AdminField>
        {messages.fields[key]}
        <Input
          spellCheck={false}
          autoCapitalize="none"
          value={typeof value === 'string' ? value : ''}
          onChange={(event) =>
            patch({ manifest: JSON.stringify({ ...spec, [key]: event.target.value }, null, 2) })
          }
        />
      </AdminField>
    )
  }
  return (
    <div className="grid gap-x-4 sm:grid-cols-2">
      {field('submitPath')}
      {!spec.responseEncoding && field('resultPath')}
      {field('modelField')}
      {field('promptField')}
      {(!!draft.imageField || !!spec.imagesField) && field('imagesField')}
      {(draft.reportsTokenUsage || !!spec.usagePath) && field('usagePath')}
      {!spec.responseEncoding && (
        <PollFields
          poll={spec.poll as PollConfig | undefined}
          dependent={
            !!(
              spec.progressPath ||
              spec.cancel ||
              spec.gatewayReceiptUsesTaskId ||
              spec.gatewayReceiptIdPath
            )
          }
          change={(poll) => patch({ manifest: JSON.stringify({ ...spec, poll }, null, 2) })}
        />
      )}
      {(!spec.responseEncoding || !!spec.streamAudio) && (
        <UsageFields
          fields={configMeters(spec.meters)}
          change={(meters) => patch({ manifest: JSON.stringify({ ...spec, meters }, null, 2) })}
        />
      )}
    </div>
  )
}
