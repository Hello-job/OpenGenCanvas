import type { AgentStep } from '@opengencanvas/client/types/agent'

/** Counts belong to this persisted read, never the current mutable editor document. */
export function canvasReadSummary(step: AgentStep, pages?: AgentStep[]) {
  if (pages) {
    const completed = pages.filter((page) => page.outcome === 'success' && !page.result?.isError)
    if (!completed.length) return null
    const nodes = new Map<string, unknown>()
    for (const page of completed) {
      const details = page.result?.details as Record<string, unknown> | undefined
      if (!Array.isArray(details?.nodes)) continue
      details.nodes.forEach((node, index) => {
        const key = node && typeof node.id === 'string' ? node.id : `${page.id}:${index}`
        nodes.set(key, node)
      })
    }
    const last = completed.at(-1)!
    return canvasReadSummary({
      ...last,
      result: {
        ...last.result,
        details: {
          ...(last.result?.details as Record<string, unknown>),
          nodes: [...nodes.values()],
        },
      },
    })
  }
  if (step.outcome !== 'success' || step.result?.isError) return null
  const details = step.result?.details as Record<string, unknown> | undefined
  if (!Array.isArray(details?.nodes)) return null
  const counts = new Map<string, number>()
  for (const node of details.nodes) {
    const kind =
      node && typeof node === 'object' && typeof node.type === 'string' ? node.type : 'unknown'
    counts.set(kind, (counts.get(kind) ?? 0) + 1)
  }
  const count = details.nodes.length
  const total =
    typeof details.totalNodes === 'number' &&
    Number.isSafeInteger(details.totalNodes) &&
    details.totalNodes >= count
      ? details.totalNodes
      : count
  return { count, total, partial: total > count, counts }
}
