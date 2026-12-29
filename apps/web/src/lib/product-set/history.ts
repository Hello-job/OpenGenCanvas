import { productTools } from '@opengencanvas/client/lib/product-set/tools'
import { imageToolTaskActive } from '@/lib/image-tool/generation'
import { imageToolUserPrompt } from '@/lib/image-tool/styles'
import type { ProductHistoryBatch } from '@opengencanvas/client/types/image-tool'

export const productHistoryTime = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'Asia/Shanghai',
})

export function productBatchTitle(batch: ProductHistoryBatch) {
  const first = batch.tasks[0]
  return (
    (first && imageToolUserPrompt(first).trim()) ||
    productTools.find((tool) => tool.id === (first?.productSet?.tool ?? 'product-set'))?.name ||
    '商品套图'
  )
}

export function productBatchProgress(batch: ProductHistoryBatch) {
  const total = Math.max(
    batch.tasks.length,
    ...batch.tasks.map((task) => task.productSet?.total ?? 1),
  )
  const done = batch.tasks.filter((task) => task.status === 'succeeded' && task.result).length
  const active = batch.tasks.filter(imageToolTaskActive).length
  const failed = batch.tasks.filter((task) => task.status === 'failed').length
  const uncertain = batch.tasks.filter((task) => task.status === 'uncertain').length
  const missing = total - batch.tasks.length
  const labels = [`已生成 ${done}/${total}`]
  if (active) labels.push(`生成中 ${active}`)
  if (failed) labels.push(`失败 ${failed}`)
  if (uncertain) labels.push(`待核对 ${uncertain}`)
  if (missing) labels.push(`缺少 ${missing} 张`)
  return { total, done, active, failed, uncertain, missing, label: labels.join(' · ') }
}
