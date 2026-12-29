import { useContext, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useStore } from 'zustand'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { formatCredits } from '@opengencanvas/client/lib/credits/amount'
import { estimateCredits, getCredits } from '@opengencanvas/client/services/api/credits'
import { combineEstimates } from '@/services/api/media-estimates'
import { useCanvasEditor, PersistenceContext } from '../context'
import { ImageGenerationContext } from '../nodes/image/execution-context'
import { executionLayers, submitAndWait } from '../../editor/groups/execution'
import { canvasEstimateRequest, imageInput } from '../../editor/image/generation'
import type { CanvasDocument } from '../../editor/document'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'

async function estimateGroup(
  doc: CanvasDocument,
  ids: string[],
  catalog: ModelTemplate[],
  scope: string,
  signal: AbortSignal,
) {
  const items = []
  for (const id of ids) {
    signal.throwIfAborted()
    const draft = imageInput(doc, catalog, id, 'estimate')
    items.push(await estimateCredits(canvasEstimateRequest(scope, draft, false), signal))
  }
  return combineEstimates(items)
}
function describePrice(total: ReturnType<typeof combineEstimates>) {
  return (total.reserveOnly ? '预占 ' : '预计 ') + formatCredits(total.amount) + ' 积分'
}
export async function quoteGroup(...args: Parameters<typeof estimateGroup>) {
  return describePrice(await estimateGroup(...args))
}
async function checkedEstimate(
  doc: CanvasDocument,
  ids: string[],
  catalog: ModelTemplate[],
  scope: string,
  userId: string,
  signal: AbortSignal,
) {
  const [price, overview] = await Promise.all([
    estimateGroup(doc, ids, catalog, scope, signal),
    getCredits(scope, false, signal),
  ])
  const member = scope.startsWith('team:') ? userId : ''
  const account = overview.accounts.find((a) => a.scopeId === scope && a.memberId === member)
  if (
    overview.billingMode === 'enforced' &&
    (!account || BigInt(account.available) < BigInt(price.reserve ?? price.amount))
  )
    throw new Error(describePrice(price) + '，可用积分不足')
  return describePrice(price)
}

export function ExecuteGroup({ id }: { id: string }) {
  const editor = useCanvasEditor()
  const persistence = useContext(PersistenceContext),
    execution = useContext(ImageGenerationContext)
  const [open, setOpen] = useState(false),
    [unfinished, setMode] = useState(true),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('')
  const stop = useRef(false)
  useEffect(
    () => () => {
      stop.current = true
    },
    [],
  )
  const doc = useStore(editor.document)
  const layers = executionLayers(doc, id, unfinished)
  const ids = layers.flat()
  const waiting = new Set(
    doc.edges
      .filter(
        (e) =>
          !e.derived &&
          ids.includes(e.source) &&
          ids.includes(e.target) &&
          !doc.nodes.find((n) => n.id === e.source)?.data.result,
      )
      .map((e) => e.target),
  )
  const ready = ids.filter((target) => !waiting.has(target))
  const { catalog, scopeId } = editor.read()
  const quote = useQuery({
    queryKey: [
      'group-quote',
      scopeId,
      id,
      ids,
      doc.nodes
        .filter(
          (n) =>
            ids.includes(n.id) ||
            doc.edges.some((e) => e.source === n.id && ids.includes(e.target)),
        )
        .map((n) => [n.id, n.data]),
      doc.edges,
    ],
    queryFn: ({ signal }) =>
      checkedEstimate(doc, ready, catalog, scopeId!, persistence?.userId ?? '', signal),
    enabled: open && !busy && !!ids.length && !!scopeId,
    retry: false,
  })
  async function run() {
    if (!execution || !persistence || busy || !scopeId || !quote.data) return
    stop.current = false
    setBusy(true)
    try {
      await persistence.controller.flush()
      const hydration = editor.read().hydration
      const failed = new Set<string>()
      let processed = 0,
        skipped = 0,
        reason = ''
      for (const layer of layers) {
        // A shared canvas may require acquiring a fresh lock for each submission.
        const limit = editor.read().collaboration ? 1 : 2
        for (let i = 0; i < layer.length && !stop.current; i += limit) {
          const batch = layer.slice(i, i + limit).filter((target) => {
            if (!doc.edges.some((e) => !e.derived && e.target === target && failed.has(e.source)))
              return true
            failed.add(target)
            skipped++
            return false
          })
          if (!batch.length) continue
          const state = editor.read()
          if (
            hydration !== state.hydration ||
            batch.some(
              (target) =>
                !state.nodes.find((n) => n.id === id)?.data.group?.members.includes(target),
            )
          )
            throw new Error('分组已变化')
          if (state.scopeId !== scopeId) throw new Error('工作空间已变化')
          await checkedEstimate(
            state,
            batch,
            state.catalog,
            scopeId,
            persistence.userId ?? '',
            new AbortController().signal,
          )
          if (stop.current) break
          setMessage('已执行 ' + processed + ' / ' + ids.length)
          await Promise.all(
            batch.map(async (target) => {
              try {
                await submitAndWait(editor, target, execution.submit, () => stop.current)
              } catch (e) {
                failed.add(target)
                reason = e instanceof Error ? e.message : '生成失败'
              }
              processed++
            }),
          )
          await persistence.controller.flush()
        }
        if (stop.current) break
      }
      setMessage(
        stop.current
          ? '已停止后续提交'
          : failed.size
            ? '失败 ' + (failed.size - skipped) + ' 项，跳过依赖 ' + skipped + ' 项。' + reason
            : '执行完成',
      )
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '执行中断')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button variant="ghost" className="h-8 px-2" disabled={!editor.canEditNode(id)}>
          {busy ? message : '整组执行'}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="z-[1100] grid w-64 gap-2 rounded-dialog border border-line bg-panel p-3 text-sm shadow-panel">
          <select
            className="h-8 rounded-control bg-field"
            disabled={busy}
            value={unfinished ? 'unfinished' : 'all'}
            onChange={(e) => {
              setMode(e.target.value === 'unfinished')
              setMessage('')
            }}
          >
            <option value="unfinished">仅执行未完成节点</option>
            <option value="all">重新执行所有生成节点</option>
          </select>
          <span>
            {ids.length} 个任务 ·{' '}
            {ids.length
              ? (quote.data ?? (quote.isError ? quote.error.message : '估算中…'))
              : '无可执行任务'}
          </span>
          {waiting.size > 0 && (
            <span>另有 {waiting.size} 项依赖尚未生成，未计入预估，将在执行前单独核价。</span>
          )}
          <span>
            每个节点提交一次，同层最多并行两项。上游失败会跳过依赖项。关闭画布会停止后续提交。
          </span>
          {message && <span role="status">{message}</span>}
          <Button
            variant={busy ? 'primary' : 'brand'}
            className="h-8"
            disabled={
              !busy &&
              (!execution || !ids.length || !quote.data || quote.isError || quote.isFetching)
            }
            onClick={() => (busy ? (stop.current = true) : void run())}
          >
            {busy ? '停止后续任务' : '确认执行'}
          </Button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
