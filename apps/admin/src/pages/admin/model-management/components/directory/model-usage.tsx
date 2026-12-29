import { useQuery } from '@tanstack/react-query'
import { EditorBody, EditorDialog } from '@/pages/admin/components/editor-dialog'
import { modelFlow as flow } from '@/i18n/messages/model-flow'
import { AdminError } from '@/pages/admin/components/request-error'
import { listModelUsage } from '../../services/model-admin'
import type { ModelAdminScope, Published } from '../../types'

export function ModelUsage({
  scope,
  model,
  close,
}: {
  scope: ModelAdminScope
  model: Published
  close: () => void
}) {
  const query = useQuery({
    queryKey: ['model-usage', scope, model.id],
    queryFn: ({ signal }) => listModelUsage(scope, model.id, signal),
    retry: false,
  })
  return (
    <EditorDialog
      size="sm"
      title={`${model.name} · ${flow.usage}`}
      dirty={false}
      busy={false}
      close={close}
    >
      <EditorBody className="pb-5">
        {query.isPending ? (
          <span role="status">正在载入…</span>
        ) : query.isError ? (
          <AdminError error={query.error.message} retry={() => void query.refetch()} />
        ) : (
          <dl className="grid grid-cols-[1fr_auto] gap-2">
            {query.data.map(({ label, available, unavailable }) => (
              <div className="contents" key={label}>
                <dt>{label}</dt>
                <dd className="m-0 text-muted-foreground">
                  {available ? '可用' : (unavailable ?? '不可用')}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </EditorBody>
    </EditorDialog>
  )
}
