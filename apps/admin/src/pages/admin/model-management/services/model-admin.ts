import { getEcommerceConfiguration } from '@opengencanvas/client/services/api/ecommerce'
import { productTools } from '@opengencanvas/client/lib/product-set/tools'
import { accountRequest, APIError } from '@opengencanvas/client/services/api/auth'
import type { components, operations } from '@opengencanvas/contracts'
import type { ConnectionTest } from '@opengencanvas/client/types/image-generation'
import type { Connection, ConnectionInput, Published, ModelInput, ModelAdminScope } from '../types'

export function modelSaveError(cause: unknown, existing: boolean) {
  if (
    cause instanceof APIError &&
    (cause.status < 500 || cause.code === 'model_encryption_unavailable')
  ) {
    return {
      message: cause.code?.startsWith('logical_coverage: ')
        ? cause.code.slice('logical_coverage: '.length)
        : cause.code === 'invalid_input'
          ? '请检查提交的配置字段'
          : cause.message,
      blocked: existing && cause.status === 409,
    }
  }
  return {
    message: existing ? '保存结果待核对，请重新载入' : '保存结果待核对，请返回列表刷新后核对',
    blocked: true,
  }
}

export function testConnection(connection: Connection) {
  return accountRequest<ConnectionTest>(`admin/connections/${connection.id}/test`, {
    version: connection.version,
  })
}

export function previewConnectionDeletion(id: string) {
  type Preview =
    operations['previewConnectionDeletion']['responses'][200]['content']['application/json']
  return accountRequest<Preview>(`admin/connections/${id}/delete-preview`)
}

export function deleteConnection(id: string, preview: string) {
  const input: operations['deleteConnection']['requestBody']['content']['application/json'] = {
    preview,
  }
  return accountRequest(`admin/connections/${id}`, input, 'DELETE')
}

export function archiveModel(model: Published) {
  const body: components['schemas']['ModelArchiveRequest'] = { version: model.version }
  return accountRequest(`admin/models/${model.id}`, body, 'DELETE')
}

export async function getModelAdminData() {
  const [catalog, connections, models] = await Promise.all([
    accountRequest<components['schemas']['ModelCatalog']>(`admin/model-catalog`),
    accountRequest<components['schemas']['ConnectionList']>('admin/connections'),
    accountRequest<components['schemas']['PublishedModelList']>(`admin/models`),
  ])
  return { ...catalog, ...connections, ...models }
}

export async function saveConnection(connection: Connection | undefined, input: ConnectionInput) {
  const result = await accountRequest<Connection>(
    `admin/connections${connection ? `/${connection.id}` : ''}`,
    input,
    connection ? 'PUT' : 'POST',
  )
  if (
    !result.id ||
    result.version !== input.version + 1 ||
    result.name !== input.name.trim() ||
    result.enabled !== input.enabled ||
    ((input.enabled || connection?.hasKey || !!input.apiKey?.trim()) && !result.hasKey)
  )
    throw new Error('保存结果不完整，请重新载入核对')
  return result
}
export async function saveModel(model: Published | undefined, input: ModelInput) {
  const result = await accountRequest<Published>(
    `admin/models${model ? `/${model.id}` : ''}`,
    input,
    model ? 'PUT' : 'POST',
  )
  if (
    !result.id ||
    result.version !== (input.version ?? 0) + 1 ||
    result.enabled !== input.enabled ||
    result.connectionId !== input.connectionId ||
    (!model && input.customMedia
      ? !result.templateId.startsWith(input.templateId + ':') ||
        result.customMedia?.upstreamModel !== input.customMedia.upstreamModel
      : result.templateId !== input.templateId) ||
    !result.gatewayModelId ||
    (input.gatewayModelId && input.gatewayModelId !== result.gatewayModelId)
  )
    throw new Error('保存结果不完整，请重新载入核对')
  return result
}

export async function listModelUsage(
  scope: ModelAdminScope,
  modelId: string,
  signal?: AbortSignal,
): Promise<{ label: string; available: boolean; unavailable?: string }[]> {
  const options = { signal }
  if (scope === 'agent') {
    const entries = [
      ['Agent', 'agent/models'],
      ['导演台', 'agent/models?scope=director'],
      ['Studio', 'agent/models?scope=studio'],
      ['脚本', 'agent/models?scope=script'],
    ] as const
    return Promise.all(
      entries.map(async ([label, path]) => {
        const catalog = await accountRequest<components['schemas']['AgentCatalog']>(
          path,
          undefined,
          'GET',
          options,
        )
        const listed = catalog.models.some((model) => model.id === modelId)
        return {
          label,
          available: listed && catalog.available,
          unavailable: listed ? '服务未就绪' : undefined,
        }
      }),
    )
  }
  const [canvas, agent, ecommerce] = await Promise.all([
    accountRequest<components['schemas']['ModelList']>('models', undefined, 'GET', options),
    accountRequest<components['schemas']['ModelList']>(
      'agent/media-models',
      undefined,
      'GET',
      options,
    ),
    getEcommerceConfiguration(signal),
  ])
  return [
    {
      label: '画布',
      available: canvas.models.some((model) => model.id === modelId && model.canGenerate),
    },
    {
      label: 'Agent 媒体',
      available: agent.models.some((model) => model.id === modelId && model.canGenerate),
    },
    ...ecommerce.tools
      .filter((tool) => tool.available && tool.model?.id === modelId)
      .map((tool) => ({
        label: productTools.find((item) => item.id === tool.tool)?.name ?? tool.tool,
        available: true,
      })),
  ]
}

type DiscoveryProtocol = NonNullable<
  operations['discoverChannelModels']['parameters']['query']
>['protocol']

export function discoverChannelModels(id: string, protocol: DiscoveryProtocol) {
  type Result = operations['discoverChannelModels']['responses'][200]['content']['application/json']
  const query = protocol ? `?${new URLSearchParams({ protocol })}` : ''
  return accountRequest<Result>(`admin/connections/${id}/discover${query}`, {}, 'POST')
}

export async function importChannelModels(connection: Connection, models: ModelInput[]) {
  type Import = operations['importChannelModels']
  const body: Import['requestBody']['content']['application/json'] = {
    version: connection.version,
    models,
  }
  const result = await accountRequest<components['schemas']['PublishedModelList']>(
    `admin/connections/${connection.id}/import`,
    body,
  )
  if (
    result.models.length !== models.length ||
    result.models.some((row) => row.enabled || row.connectionId !== connection.id)
  ) {
    throw new Error('导入结果不完整，请重新载入核对')
  }
  return result
}

export function exportChannel(id: string) {
  return accountRequest<{ bundle: components['schemas']['ChannelBundle']; hash: string }>(
    `admin/connections/${id}/export`,
  )
}
export function transferChannel(input: components['schemas']['TransferInput']) {
  return accountRequest<components['schemas']['TransferPlan']>('admin/channel-transfer', input)
}

export function exportArchive(ids: string[], includePricing: boolean) {
  return accountRequest<components['schemas']['ChannelArchive']>(
    'admin/credits/channel-archive/export',
    { ids, includePricing },
  )
}
export function importArchive(input: components['schemas']['ArchiveImport']) {
  return accountRequest<components['schemas']['ArchivePlan']>(
    'admin/credits/channel-archive/import',
    input,
  )
}

export function listChannelArchives(before: string) {
  return accountRequest<components['schemas']['ArchiveHistory'][]>(
    'admin/credits/channel-archive/history' +
      (before ? '?before=' + encodeURIComponent(before) : ''),
  )
}
export function restoreChannelArchive(id: string) {
  return accountRequest<components['schemas']['ArchiveHistory']>(
    `admin/credits/channel-archive/${id}/restore`,
    {},
  )
}

export function setModelTags(model: Published, tags: string[], icon: string, description: string) {
  const input: operations['setModelTags']['requestBody']['content']['application/json'] = {
    version: model.version,
    tags,
    icon,
    description,
  }
  return accountRequest(`admin/models/${model.id}/tags`, input, 'PUT')
}

export function archiveModelBatch(models: Published[]) {
  const input: operations['archiveModelBatch']['requestBody']['content']['application/json'] = {
    items: models.map(({ id, version, affectedModels }) => ({
      id,
      version,
      affectedModels: affectedModels ?? [],
    })),
  }
  return accountRequest('admin/models/bulk-archive', input)
}

export function saveChannelModelOrder(connectionId: string, models: Published[]) {
  const input: operations['setChannelModelOrder']['requestBody']['content']['application/json'] = {
    items: models.map(({ id, version }) => ({ id, version })),
  }
  return accountRequest(`admin/connections/${connectionId}/model-order`, input, 'PUT')
}

export function saveConnectionOrder(expectedIds: string[], ids: string[]) {
  const input: components['schemas']['ProviderConnectionOrder'] = { expectedIds, ids }
  return accountRequest<void>('admin/connection-order', input, 'PUT')
}
