import { offerMessages as m } from '@/i18n/messages/channel-offers'
import { compatibilityOptionIcon } from '@/pages/admin/components/option-icons'
import { Checkbox } from '@openmera/ui/components/ui/beui/checkbox'
import { AdminDisclosure, AdminField } from '@/pages/admin/components/form-fields'
import { Input } from '@/components/ui/beui/input'
import { FormSelect as Select } from '@/components/ui/form-select'
import { ChatAttachmentFields } from './chat-attachment-fields'
import { reasoningEfforts } from '../../constants/chat-models'
import type { ChatConfig } from '../../types'

type MappingField = keyof NonNullable<ChatConfig['responseMapping']>

export function ChatModelSettings({
  value,
  enabled,
  onChange,
}: {
  value: ChatConfig
  enabled: boolean
  onChange: (value: ChatConfig) => void
}) {
  function change<K extends keyof ChatConfig>(key: K, next: ChatConfig[K]) {
    onChange({ ...value, [key]: next })
  }
  const selectors = value.responseMapping
  function mapField(key: MappingField, path: string) {
    const next = { ...selectors, [key]: path }
    if (key === 'toolCallsPath' && !path) {
      delete next.toolIndexPath
      delete next.toolIdPath
      delete next.toolNamePath
      delete next.toolArgsPath
    }
    change('responseMapping', Object.values(next).some(Boolean) ? next : undefined)
  }
  return (
    <>
      <AdminField>
        兼容预设
        <Select
          value={value.compatibilityProfile}
          onValueChange={(nextValue) => {
            const profile = nextValue as ChatConfig['compatibilityProfile']
            onChange({
              ...value,
              compatibilityProfile: profile,
              responseMapping: profile === 'gemini-native-v1' ? undefined : value.responseMapping,
              maxTokensField: profile === 'openai-chat-v1' ? 'max_completion_tokens' : 'max_tokens',
              supportsImages: profile === 'deepseek-chat-v1' ? false : value.supportsImages,
              maxImages: profile === 'deepseek-chat-v1' ? 0 : value.maxImages,
              supportsVideos: profile === 'gemini-native-v1' ? value.supportsVideos : false,
              maxVideos: profile === 'gemini-native-v1' ? value.maxVideos : 0,
              includeUsage: profile === 'gemini-native-v1' ? false : value.includeUsage,
              allowedReasoningEfforts:
                profile === 'gemini-native-v1' ? [] : value.allowedReasoningEfforts,
              reasoningEffort:
                profile === 'gemini-native-v1' ? 'provider-default' : value.reasoningEffort,
            })
          }}
          aria-label="兼容预设"
          renderOptionIcon={compatibilityOptionIcon}
        >
          <option value="generic-chat-v1">通用 Chat Completions</option>
          <option value="openai-chat-v1">OpenAI Chat Completions</option>
          <option value="deepseek-chat-v1">DeepSeek</option>
          <option value="gemini-native-v1">Gemini 原生</option>
        </Select>
      </AdminField>
      {value.compatibilityProfile !== 'gemini-native-v1' && (
        <AdminDisclosure title={m.protocol}>
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                ['textPath', '文本路径'],
                ['reasoningPath', '推理路径'],
                ['toolCallsPath', '工具调用列表路径'],
                ...(selectors?.toolCallsPath
                  ? [
                      ['toolIndexPath', '调用序号路径'],
                      ['toolIdPath', '调用 ID 路径'],
                      ['toolNamePath', '函数名路径'],
                      ['toolArgsPath', '函数参数路径'],
                    ]
                  : []),
              ] as const
            ).map(([key, label]) => (
              <AdminField key={key}>
                {label}
                <Input
                  value={selectors?.[key as MappingField] ?? ''}
                  maxLength={649}
                  spellCheck={false}
                  onChange={(e) => mapField(key as MappingField, e.target.value)}
                />
              </AdminField>
            ))}
          </div>
          <AdminField>
            输出上限字段
            <Select
              value={value.maxTokensField}
              onValueChange={(nextValue) =>
                change('maxTokensField', nextValue as ChatConfig['maxTokensField'])
              }
              aria-label="输出上限字段"
            >
              <option value="max_tokens">max_tokens</option>
              <option value="max_completion_tokens">max_completion_tokens</option>
            </Select>
          </AdminField>
        </AdminDisclosure>
      )}
      <div className="mt-4 grid grid-cols-2 gap-4">
        <AdminField>
          上下文窗口
          <Input
            type="number"
            min={1}
            max={2000000}
            step={1}
            required={enabled}
            value={value.contextWindow ?? ''}
            onChange={(e) =>
              change('contextWindow', e.target.value === '' ? undefined : e.target.valueAsNumber)
            }
          />
        </AdminField>
        <AdminField>
          输出上限
          <Input
            type="number"
            min={1}
            max={Math.min(value.contextWindow ?? 131072, 131072)}
            step={1}
            required={enabled}
            value={value.maxOutputTokens ?? ''}
            onChange={(e) =>
              change('maxOutputTokens', e.target.value === '' ? undefined : e.target.valueAsNumber)
            }
          />
        </AdminField>
      </div>
      <AdminField>
        能力依据
        <Input
          maxLength={1000}
          required={
            enabled ||
            value.allowedReasoningEfforts.length > 0 ||
            value.supportsImages ||
            value.supportsVideos
          }
          placeholder="供应商文档地址或型号说明"
          value={value.capabilitySource}
          onChange={(e) => change('capabilitySource', e.target.value)}
        />
      </AdminField>
      <Checkbox
        className="mr-5 mb-4 min-h-8 [&_button]:size-3.5 [&_svg]:size-3.5"
        label={'支持图片输入'}
        checked={value.supportsImages ?? false}
        disabled={value.compatibilityProfile === 'deepseek-chat-v1'}
        onCheckedChange={(checked) =>
          onChange({
            ...value,
            supportsImages: checked,
            maxImages: checked ? undefined : 0,
          })
        }
      />
      <Checkbox
        className="mr-5 mb-4 min-h-8 [&_button]:size-3.5 [&_svg]:size-3.5"
        label={m.script}
        checked={value.allowScript ?? false}
        onCheckedChange={(allowed) => change('allowScript', allowed)}
      />
      <ChatAttachmentFields value={value} onChange={onChange} />
      {value.compatibilityProfile === 'gemini-native-v1' && (
        <>
          <Checkbox
            className="mr-5 mb-4 min-h-8 [&_button]:size-3.5 [&_svg]:size-3.5"
            label={'支持视频与音轨输入'}
            checked={value.supportsVideos ?? false}
            onCheckedChange={(checked) =>
              onChange({
                ...value,
                supportsVideos: checked,
                maxVideos: checked ? 2 : 0,
              })
            }
          />
          {value.supportsVideos && (
            <AdminField>
              视频输入上限
              <Input
                type="number"
                min={1}
                max={2}
                required
                value={value.maxVideos ?? ''}
                onChange={(event) =>
                  change(
                    'maxVideos',
                    event.target.value === '' ? undefined : event.target.valueAsNumber,
                  )
                }
              />
            </AdminField>
          )}
        </>
      )}
      <Checkbox
        className="mr-5 mb-4 min-h-8 [&_button]:size-3.5 [&_svg]:size-3.5"
        label={m.usageRequest}
        checked={value.includeUsage}
        disabled={value.compatibilityProfile === 'gemini-native-v1'}
        onCheckedChange={(checked) => change('includeUsage', checked)}
      />
      {value.compatibilityProfile !== 'gemini-native-v1' && (
        <AdminDisclosure title={m.reasoning}>
          <div role="group" aria-label="支持的思考强度" className="mb-5">
            <span className="mb-2 block text-sm">支持的思考强度</span>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {reasoningEfforts.map((effort) => (
                <Checkbox
                  key={effort}
                  className="mr-5 mb-4 min-h-8 [&_button]:size-3.5 [&_svg]:size-3.5"
                  label={effort}
                  checked={value.allowedReasoningEfforts.includes(effort)}
                  onCheckedChange={(checked) => {
                    const allowed = checked
                      ? reasoningEfforts.filter(
                          (item) => item === effort || value.allowedReasoningEfforts.includes(item),
                        )
                      : value.allowedReasoningEfforts.filter((item) => item !== effort)
                    onChange({
                      ...value,
                      allowedReasoningEfforts: allowed,
                      reasoningEffort:
                        value.reasoningEffort !== 'provider-default' &&
                        !allowed.includes(value.reasoningEffort)
                          ? 'provider-default'
                          : value.reasoningEffort,
                    })
                  }}
                />
              ))}
            </div>
          </div>
          <AdminField>
            默认思考强度
            <Select
              value={value.reasoningEffort}
              onValueChange={(nextValue) =>
                change('reasoningEffort', nextValue as ChatConfig['reasoningEffort'])
              }
              aria-label="默认思考强度"
            >
              <option value="provider-default">供应商默认</option>
              {value.allowedReasoningEfforts.map((effort) => (
                <option key={effort} value={effort}>
                  {effort}
                </option>
              ))}
            </Select>
          </AdminField>
        </AdminDisclosure>
      )}
    </>
  )
}
