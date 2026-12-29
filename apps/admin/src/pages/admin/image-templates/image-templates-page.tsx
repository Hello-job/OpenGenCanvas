import { StatusBadge } from '@/pages/admin/components/status-badge'
import { imageTemplateMessages as messages } from '@/i18n/messages/image-templates'
import {
  AdminToolbar,
  AdminSearch,
  AdminTablePanel,
  AdminRefresh,
} from '@/pages/admin/components/list-layout'
import { useDeferredValue, useState } from 'react'
import { Plus, Pencil, Images } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormSelect as Select } from '@/components/ui/form-select'
import { statusOptionIcon } from '@/pages/admin/components/option-icons'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRowHeader,
} from '@/components/ui/table'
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
      <AdminToolbar>
        <AdminSearch
          aria-label={messages.search}
          placeholder={messages.search}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value)
            setPage(0)
          }}
        />
        <Select
          aria-label={messages.status}
          className="h-9"
          renderOptionIcon={statusOptionIcon}
          value={status}
          onValueChange={(value) => {
            setStatus(value)
            setPage(0)
          }}
        >
          <option value="">{messages.allStatuses}</option>
          <option value="draft">{messages.draft}</option>
          <option value="published">{messages.published}</option>
          <option value="disabled">{messages.disabled}</option>
        </Select>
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
          <Table>
            <TableHeader>
              <tr>
                <TableHead>{messages.template}</TableHead>
                <TableHead>{messages.category}</TableHead>
                <TableHead>{messages.generationMode}</TableHead>
                <TableHead>{messages.status}</TableHead>
                <TableHead>{messages.sortOrder}</TableHead>
                <TableHead>{messages.version}</TableHead>
                <TableHead className="w-20 text-right">{messages.actions}</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <TableRowHeader>
                    <span className="flex items-center gap-3">
                      {row.draft.previewUrl && (
                        <img
                          src={templateCoverSrc(row.draft.previewUrl)}
                          alt=""
                          className="rounded-admin-tile h-12 w-14 object-cover"
                        />
                      )}
                      <span className="max-w-[min(12rem,40vw)] truncate" title={row.draft.name}>
                        {row.draft.name}
                      </span>
                    </span>
                  </TableRowHeader>
                  <TableCell>
                    {templateCategories.find(([id]) => id === row.draft.category)?.[1]}
                  </TableCell>
                  <TableCell>
                    {productTools.find((tool) => tool.id === row.draft.productTool)?.name ??
                      messages.imageGeneration}
                  </TableCell>
                  <TableCell>
                    <StatusBadge
                      tone={!row.published ? 'warning' : row.enabled ? 'success' : 'neutral'}
                    >
                      {statusLabel(row)}
                    </StatusBadge>
                  </TableCell>
                  <TableCell>{row.sortOrder}</TableCell>
                  <TableCell>{row.version}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={messages.editByName(row.draft.name)}
                      disabled={query.isError || query.isFetching}
                      onClick={() => setEditing(row.id)}
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                  </TableCell>
                </tr>
              ))}
            </TableBody>
          </Table>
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
