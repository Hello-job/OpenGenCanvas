import { StatusBadge } from '@/pages/admin/components/status-badge'
import { imageTemplateMessages as messages } from '@/i18n/messages/image-templates'
import {
  AdminToolbar,
  AdminSearch,
  AdminTablePanel,
  AdminRefresh,
} from '@/pages/admin/components/list-layout'
import { useDeferredValue, useState } from 'react'
import { Plus, Images } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { MediaCard } from '../components/media-card'
import { SegmentedFilter } from '../components/segmented-filter'

import { AdminError } from '@/pages/admin/components/request-error'
import { AdminHeading } from '@/pages/admin/components/page-heading'
import { Pagination } from '@/pages/admin/components/pagination'
import { useImageTemplateAdmin } from './hooks/use-image-template-admin'
import { templateCoverSrc } from './services/image-template-admin'
import { templateCategories } from '@opengencanvas/client/lib/image-creations/templates'
import { productTools } from '@opengencanvas/client/lib/product-set/tools'
import { TemplateEditorDialog } from './components/editor/template-editor'
import type { ImageTemplateConfig } from '@opengencanvas/client/types/image-creations'

const statusLabel = (row: ImageTemplateConfig) =>
  !row.published ? messages.draft : row.enabled ? messages.published : messages.disabled

export function ImageTemplatesPage() {
  const [search, setSearch] = useState('')
  const queryText = useDeferredValue(search)
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(0)
  const [editing, setEditing] = useState<string>()
  const { query, changed } = useImageTemplateAdmin(queryText, status, page)
  const rows = query.data?.templates ?? []
  return (
    <>
      <AdminHeading title={messages.title}>
        <AdminRefresh
          label={messages.reload}
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        />
        <Button disabled={query.isPending || query.isError} onClick={() => setEditing('new')}>
          <Plus className="size-3.5" />
          {messages.addTemplate}
        </Button>
      </AdminHeading>
      <AdminToolbar className="admin-media-toolbar">
        <SegmentedFilter
          label={messages.status}
          options={[
            { value: '', label: messages.allStatuses },
            { value: 'published', label: messages.published },
            { value: 'draft', label: messages.draft },
            { value: 'disabled', label: messages.disabled },
          ]}
          value={status}
          onChange={(next) => {
            setStatus(next)
            setPage(0)
          }}
        />
        <AdminSearch
          aria-label={messages.search}
          placeholder={messages.search}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value)
            setPage(0)
          }}
        />
      </AdminToolbar>
      <AdminError error={query.error?.message ?? ''} retry={() => void query.refetch()} />
      {(query.isPending || query.data) && (
        <AdminTablePanel
          label={messages.title}
          loading={query.isPending}
          empty={!rows.length && !query.isError}
          icon={Images}
          footer={
            query.data && <Pagination page={page} total={query.data.total} onChange={setPage} />
          }
        >
          <div className="admin-media-grid">
            {rows.map((row) => (
              <MediaCard
                key={row.id}
                name={row.draft.name}
                label={messages.editByName(row.draft.name)}
                meta={
                  <>
                    <span>
                      {[
                        templateCategories.find(([id]) => id === row.draft.category)?.[1],
                        productTools.find((tool) => tool.id === row.draft.productTool)?.name ??
                          messages.imageGeneration,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                    <span>
                      {messages.sortOrder} {row.sortOrder} · {messages.version} {row.version}
                    </span>
                  </>
                }
                status={
                  <StatusBadge
                    tone={!row.published ? 'warning' : row.enabled ? 'success' : 'neutral'}
                  >
                    {statusLabel(row)}
                  </StatusBadge>
                }
                disabled={query.isError || query.isFetching}
                onEdit={() => setEditing(row.id)}
              >
                {row.draft.previewUrl ? (
                  <img
                    loading="lazy"
                    src={templateCoverSrc(row.draft.previewUrl)}
                    alt=""
                    className="size-full object-cover"
                  />
                ) : (
                  <Images className="size-7 text-muted-foreground" aria-hidden />
                )}
              </MediaCard>
            ))}
          </div>
        </AdminTablePanel>
      )}
      {editing && (
        <TemplateEditorDialog
          key={editing}
          id={editing}
          readFailed={query.isError}
          changed={changed}
          close={() => setEditing(undefined)}
        />
      )}
    </>
  )
}
