import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { FormError } from '@openmera/ui/components/ui/form-error'
import { apiErrorMessage } from '@openmera/client/services/api/auth'
import { Input } from '@/components/ui/beui/input'
import { AdminField } from '@/pages/admin/components/form-fields'
import {
  adminMediaTaskHistory,
  recoverAdminVideoTasks,
  type AdminMediaRecoverInput,
} from '../services/media-task-actions'

const statuses = {
  queued: '排队',
  checking: '核对中',
  confirmed: '已取消',
  completed: '已完成',
  failed: '失败',
  uncertain: '待核对',
}

const taskIDPattern = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function MediaTaskActions({ initialTaskId = '' }: { initialTaskId?: string }) {
  const [draft, setDraft] = useState(initialTaskId)
  const [taskId, setTaskId] = useState(initialTaskId)
  const [upstreamTaskId, setUpstreamTaskId] = useState('')
  const [resultUrl, setResultUrl] = useState('')
  const [evidence, setEvidence] = useState('')
  const ids = [...new Set(draft.split(/[\s,，]+/).filter(Boolean))]
  const valid = ids.length > 0 && ids.length <= 50 && ids.every((id) => taskIDPattern.test(id))
  const [error, setError] = useState('')
  const client = useQueryClient()
  const history = useQuery({
    queryKey: ['admin-media-actions', taskId],
    queryFn: ({ signal }) => adminMediaTaskHistory(taskId, signal),
    enabled: taskIDPattern.test(taskId),
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.actions.some((row) => row.status === 'queued' || row.status === 'checking')
        ? 2000
        : false,
  })
  const recover = useMutation({
    mutationFn: recoverAdminVideoTasks,
    onSuccess: (response) => {
      setUpstreamTaskId('')
      setResultUrl('')
      setEvidence('')
      if (response.results[0]) setTaskId(response.results[0].taskId)
      void client.invalidateQueries({ queryKey: ['admin-media-actions'] })
    },
  })
  function submit() {
    setError('')
    if (!valid || recover.isPending) return
    const upstream = upstreamTaskId.trim()
    const url = resultUrl.trim()
    const note = evidence.trim()
    if ((upstream || url) && (!note || ids.length !== 1 || !!upstream === !!url)) {
      setError('补录时请选择一条任务，填写一个上游编号或结果地址及核对依据')
      return
    }
    const input: AdminMediaRecoverInput = {
      items: ids.map((taskId) => ({
        taskId,
        ...(upstream ? { upstreamTaskId: upstream } : {}),
        ...(url ? { resultUrl: url } : {}),
        ...(note ? { evidence: note } : {}),
      })),
    }
    recover.mutate(input)
  }

  return (
    <div className="grid gap-3 text-sm">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <fieldset disabled={recover.isPending}>
          <AdminField>
            任务编号
            <textarea
              className="min-h-20 rounded-md border border-input bg-field px-3 py-2 text-sm"
              value={draft}
              maxLength={2000}
              onChange={(e) => setDraft(e.target.value)}
            />
          </AdminField>
          {ids.length === 1 && (
            <>
              <AdminField>
                上游任务编号
                <Input
                  value={upstreamTaskId}
                  maxLength={200}
                  onChange={(e) => setUpstreamTaskId(e.target.value)}
                />
              </AdminField>
              <AdminField>
                结果地址
                <Input
                  value={resultUrl}
                  type="url"
                  maxLength={4096}
                  onChange={(e) => setResultUrl(e.target.value)}
                />
              </AdminField>
              <AdminField>
                核对依据
                <Input
                  value={evidence}
                  maxLength={1000}
                  onChange={(e) => setEvidence(e.target.value)}
                />
              </AdminField>
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={!valid || recover.isPending}>
              {recover.isPending ? '提交中…' : '回查原任务'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!valid || ids.length !== 1}
              onClick={() => {
                if (ids[0] === taskId) void history.refetch()
                else setTaskId(ids[0])
              }}
            >
              查看处理记录
            </Button>
          </div>
        </fieldset>
      </form>
      <FormError>{error || recover.error?.message || history.error?.message || ''}</FormError>
      {!!recover.data?.results.length && (
        <ul className="grid gap-1">
          {recover.data.results.map((row) => (
            <li key={row.taskId} className="flex flex-wrap items-center justify-between gap-2">
              <Button variant="ghost" size="sm" onClick={() => setTaskId(row.taskId)}>
                {row.taskId}
              </Button>
              <span>
                {row.error ? apiErrorMessage(row.error) : statuses[row.action?.status ?? 'queued']}
              </span>
            </li>
          ))}
        </ul>
      )}
      {!!history.data?.actions.length && (
        <ul className="grid gap-2 border-t border-admin-line pt-3" aria-label="处理记录">
          {history.data.actions.map((row) => (
            <li key={row.id} className="flex flex-wrap gap-2">
              <time dateTime={row.updatedAt}>
                {new Date(row.updatedAt).toLocaleString('zh-CN')}
              </time>
              <span>{row.operation === 'cancel' ? '取消' : '回查'}</span>
              <span>{statuses[row.status]}</span>
              {row.code && <span>{apiErrorMessage(row.code)}</span>}
              {row.hasEvidence && <span>附核对依据</span>}
              <span className="break-all text-muted-foreground">{row.requestedBy}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
