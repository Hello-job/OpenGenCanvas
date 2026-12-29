import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { useContext, useState } from 'react'
import { ButtonLink } from '@opengencanvas/ui/components/ui/beui/button/base'
import { CanvasAgentBridgeContext } from '@/pages/agent/components/canvas/canvas-agent-bridge-context'
import { ConfirmationCard } from '@/components/ui/beautiful-ui/confirmation-card'
import { ToolChips } from '@/components/ui/beautiful-ui/tool-chips'
import type { AgentCanvasOperation } from '@opengencanvas/client/types/agent'

export function CanvasOperationCard({
  operation,
  stale,
  title = '画布修改',
  arrangement = false,
}: {
  operation: AgentCanvasOperation
  stale: boolean
  title?: string
  arrangement?: boolean
}) {
  const confirmAction = useAppConfirmation()
  const bridge = useContext(CanvasAgentBridgeContext)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const automatic = operation.permissionMode === 'automatic' || operation.kind === 'media_prepare'
  const labels = {
    pending: '待保存',
    applied: '已保存',
    rejected: '已拒绝',
    conflict: '保存冲突',
    cancelled: '已取消',
  }
  const decide = async (approve: boolean) => {
    if (!bridge || busy || stale) return
    setBusy(true)
    try {
      await bridge.decideOperation(operation, approve)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败')
    } finally {
      setBusy(false)
    }
  }
  const { nodes, edges } = operation.batch
  const deleted = nodes.delete?.length ?? 0
  const deleteWarning = deleted ? `将删除 ${deleted} 个节点。` : undefined
  const changes = [
    ...nodes.create.map((node) => `新增 ${node.name}：${node.data.text || node.data.prompt || ''}`),
    ...nodes.update.map(
      (node) =>
        `修改 ${node.changes.name || '节点'}：${arrangement && node.changes.position ? `位置 (${Math.round(node.changes.position.x)}, ${Math.round(node.changes.position.y)})` : node.changes.data?.text || node.changes.data?.prompt || (node.changes.position ? '位置' : '')}`,
    ),
    ...(edges.create.length ? [`连接 ${edges.create.length} 条引用`] : []),
  ]
  return (
    <div className="my-2 min-w-0 text-sm">
      {operation.status === 'pending' && !automatic ? (
        <ConfirmationCard
          title="待执行的画布修改"
          description={title}
          items={changes}
          warning={deleteWarning}
          busy={busy}
          disabled={!bridge || busy || stale}
          onApprove={async () => {
            if (
              await confirmAction({
                title: '执行画布修改？',
                description: deleteWarning,
                confirmLabel: '确认执行',
                destructive: !!deleteWarning,
              })
            )
              await decide(true)
          }}
          onReject={() => void decide(false)}
        />
      ) : (
        <ToolChips
          steps={[
            {
              id: operation.id,
              icon: 'write',
              label: title,
              chip:
                operation.status === 'pending' && automatic ? '保存中' : labels[operation.status],
              pending: operation.status === 'pending',
              failed: operation.status === 'conflict',
              detail: changes.map((text) => ({ text })),
            },
          ]}
        />
      )}
      {!bridge && operation.status === 'pending' && (
        <ButtonLink size="sm" variant="ghost" href={`/canvas/${operation.canvasId}`}>
          打开画布
        </ButtonLink>
      )}
      {operation.status === 'conflict' && (
        <Alert className="w-full">画布版本或编辑资格已变化，请核对当前画布；本次修改未保存。</Alert>
      )}
      {error && <FormError>{error}</FormError>}
    </div>
  )
}
