import { attachmentMessages as m } from '@/i18n/messages/attachment-limits'
import type { RuntimePolicy } from '../types'

type PolicyGroup = Exclude<keyof RuntimePolicy, 'creditBillingMode'>

type PolicyField = {
  [G in PolicyGroup]: {
    group: G
    name: keyof RuntimePolicy[G]
    label: string
    unit: string
    min: number
    max: number
    advanced?: boolean
    notice?: string
  }
}[PolicyGroup]

export type PolicySection = {
  id: string
  label: string
  fields: PolicyField[]
}

export const policySections: PolicySection[] = [
  { id: 'billing', label: '生成计费', fields: [] },
  {
    id: 'attachments',
    label: m.title,
    fields: [
      {
        group: 'resource',
        name: 'agentImages',
        label: m.images,
        unit: m.imageUnit,
        min: 1,
        max: 32,
        notice: m.imageHint,
      },
      {
        group: 'resource',
        name: 'agentDocuments',
        label: m.count,
        unit: m.fileUnit,
        min: 1,
        max: 32,
        notice: m.countHint,
      },
      {
        group: 'resource',
        name: 'agentDocumentMB',
        label: m.single,
        unit: m.sizeUnit,
        min: 1,
        max: 20,
        notice: m.singleHint,
      },
      {
        group: 'resource',
        name: 'agentDocumentsMB',
        label: m.total,
        unit: m.sizeUnit,
        min: 1,
        max: 640,
        notice: m.totalHint,
      },
    ],
  },
  {
    id: 'resources',
    label: '资源配额',
    fields: [
      {
        group: 'resource',
        name: 'uploadImageMB',
        label: '上传图片单文件',
        unit: 'MB',
        min: 1,
        max: 30,
      },
      {
        group: 'resource',
        name: 'generatedImageMB',
        label: '生成图片单文件',
        unit: 'MB',
        min: 1,
        max: 30,
      },
      {
        group: 'resource',
        name: 'generatedVideoMB',
        label: '生成视频单文件',
        unit: 'MB',
        min: 1,
        max: 256,
      },
      {
        group: 'resource',
        name: 'dailyUploadMB',
        label: '账户每日上传',
        unit: 'MB',
        min: 0,
        max: 1000000000,
        advanced: true,
        notice: '按 UTC 自然日统计；0 表示不限制',
      },
      {
        group: 'resource',
        name: 'storedFileMB',
        label: '账户文件容量',
        unit: 'MB',
        min: 0,
        max: 1000000000,
        advanced: true,
        notice: '包含已有文件和生成预留容量；0 表示不限制',
      },
      {
        group: 'resource',
        name: 'assetCount',
        label: '账户素材数量',
        unit: '个',
        min: 0,
        max: 1000000000,
        advanced: true,
        notice: '图片与视频合计；0 表示不限制',
      },
      {
        group: 'resource',
        name: 'canvasCount',
        label: '账户画布数量',
        unit: '个',
        min: 0,
        max: 1000000000,
        advanced: true,
        notice: '0 表示不限制',
      },
    ],
  },
  {
    id: 'tasks',
    label: '任务并发与超时',
    fields: [
      {
        group: 'task',
        name: 'activeMedia',
        label: '账户活动媒体任务',
        unit: '个',
        min: 1,
        max: 1000,
      },
      {
        group: 'task',
        name: 'activeAgent',
        label: '账户活动 Agent 运行',
        unit: '个',
        min: 1,
        max: 1000,
      },
      {
        group: 'task',
        name: 'queueTimeoutMinutes',
        label: '排队超时',
        unit: '分钟',
        min: 1,
        max: 1440,
      },
      {
        group: 'task',
        name: 'imageTimeoutMinutes',
        label: '图片任务超时',
        unit: '分钟',
        min: 1,
        max: 1440,
      },
      {
        group: 'task',
        name: 'videoTimeoutMinutes',
        label: '视频任务超时',
        unit: '分钟',
        min: 1,
        max: 1440,
      },
      {
        group: 'task',
        name: 'imageWorkers',
        label: '媒体 Worker 数',
        unit: '个',
        min: 1,
        max: 32,
        advanced: true,
        notice: '每个进程的 River 并发；重启服务后生效',
      },
      {
        group: 'task',
        name: 'agentWorkers',
        label: 'Agent Worker 数',
        unit: '个',
        min: 1,
        max: 32,
        advanced: true,
        notice: '每个进程的 River 并发；重启服务后生效',
      },
    ],
  },
  {
    id: 'agent',
    label: 'Agent 执行',
    fields: [
      {
        group: 'task',
        name: 'agentRunTimeoutSeconds',
        label: '单轮运行超时',
        unit: '秒',
        min: 10,
        max: 3600,
      },
      {
        group: 'task',
        name: 'agentStepTimeoutSeconds',
        label: '单步模型超时',
        unit: '秒',
        min: 10,
        max: 600,
        notice: '不超过单轮超时及连接超时',
      },
      {
        group: 'task',
        name: 'agentOutputTokens',
        label: '单步输出预算',
        unit: 'token',
        min: 256,
        max: 131072,
        notice: '实际值还受模型输出与上下文上限约束',
      },
      {
        group: 'task',
        name: 'studioOutputTokens',
        label: '3D-BOX 输出预算',
        unit: 'token',
        min: 256,
        max: 131072,
        notice: '仅用于新 3D-BOX 请求；还受模型输出与上下文上限约束',
      },
      {
        group: 'task',
        name: 'agentModelCalls',
        label: '单轮模型调用',
        unit: '次',
        min: 1,
        max: 64,
        advanced: true,
      },
      {
        group: 'task',
        name: 'agentToolCalls',
        label: '单轮工具调用',
        unit: '次',
        min: 1,
        max: 128,
        advanced: true,
      },
      {
        group: 'task',
        name: 'agentMediaRequests',
        label: '单轮媒体请求',
        unit: '次',
        min: 1,
        max: 32,
        advanced: true,
      },
    ],
  },
  {
    id: 'requests',
    label: '频控与熔断',
    fields: [
      {
        group: 'request',
        name: 'taskCreatePerMinute',
        label: '账户任务创建',
        unit: '次/分钟',
        min: 1,
        max: 100000,
      },
      {
        group: 'request',
        name: 'uploadPerMinute',
        label: '账户图片上传',
        unit: '次/分钟',
        min: 1,
        max: 100000,
      },
      {
        group: 'request',
        name: 'canvasCreatePerMinute',
        label: '账户画布创建',
        unit: '次/分钟',
        min: 1,
        max: 100000,
      },
      {
        group: 'request',
        name: 'canvasSavePerMinute',
        label: '账户画布保存',
        unit: '次/分钟',
        min: 1,
        max: 100000,
      },
      {
        group: 'request',
        name: 'circuitFailures',
        label: '连接失败阈值',
        unit: '次/分钟',
        min: 0,
        max: 100,
        advanced: true,
        notice: '0 表示关闭熔断；不重发生成请求',
      },
      {
        group: 'request',
        name: 'circuitOpenSeconds',
        label: '连接熔断时长',
        unit: '秒',
        min: 1,
        max: 3600,
        advanced: true,
      },
    ],
  },
]

export function policyFieldValue(policy: RuntimePolicy, field: PolicyField): number {
  return (policy[field.group] as Record<string, number>)[field.name]
}
