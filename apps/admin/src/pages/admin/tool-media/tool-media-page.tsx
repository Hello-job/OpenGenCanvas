import { StatusBadge } from '@/pages/admin/components/status-badge'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ImagePlay, Pencil, Upload } from 'lucide-react'
import { webHref } from '@opengencanvas/client/lib/auth/login-redirect'
import {
  getToolMedia,
  toolMediaQueryKey,
  toolMediaSource,
  type ToolMediaCatalog,
} from '@opengencanvas/client/lib/tool-media'
import {
  coverSlots,
  exampleSlots,
  type ToolMediaSlot,
} from '@opengencanvas/client/lib/tool-media-catalog'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRowHeader,
} from '@/components/ui/table'
import { AdminRefresh, AdminSearch, AdminTablePanel, AdminToolbar } from '../components/list-layout'
import { AdminError } from '@/pages/admin/components/request-error'
import { AdminHeading } from '@/pages/admin/components/page-heading'
import {
  EditorBody,
  EditorCancel,
  EditorDialog,
  EditorFooter,
} from '@/pages/admin/components/editor-dialog'
import { Pagination } from '@/pages/admin/components/pagination'
import { saveToolMedia, toolMediaAction } from './services/tool-media'

const groups = { covers: '工具卡片封面', examples: '工作区示例' } as const
type Group = keyof typeof groups

export function ToolMediaPage() {
  const client = useQueryClient()
  const query = useQuery({
    queryKey: toolMediaQueryKey,
    queryFn: ({ signal }) => getToolMedia(signal),
  })
  const [group, setGroup] = useState<Group>('covers')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [editing, setEditing] = useState<ToolMediaSlot>()
  const [saved, setSaved] = useState('')
  const matches = (group === 'covers' ? coverSlots : exampleSlots).filter((slot) =>
    `${slot.tool} ${slot.label}`.includes(search.trim()),
  )
  const currentPage = Math.min(page, Math.max(0, Math.ceil(matches.length / 20) - 1))
  const catalog = query.data
  return (
    <>
      <AdminHeading title="工具封面与示例">
        <AdminRefresh
          disabled={query.isFetching || !!editing}
          onClick={() => void query.refetch()}
        />
      </AdminHeading>
      <AdminToolbar>
        <div role="group" aria-label="素材用途" className="admin-segments">
          {(Object.entries(groups) as [Group, string][]).map(([key, label]) => (
            <Button
              key={key}
              type="button"
              variant={group === key ? 'secondary' : 'ghost'}
              aria-pressed={group === key}
              onClick={() => {
                setGroup(key)
                setPage(0)
              }}
            >
              {label}
            </Button>
          ))}
        </div>
        <AdminSearch
          aria-label="搜索工具或示例"
          placeholder="搜索工具或示例"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value)
            setPage(0)
          }}
        />
      </AdminToolbar>
      <AdminError error={query.error?.message ?? ''} retry={() => void query.refetch()} />
      {saved && (
        <p role="status" className="mb-3 text-soft">
          {saved}
        </p>
      )}
      <AdminTablePanel
        label={groups[group]}
        loading={query.isPending}
        empty={!matches.length}
        icon={ImagePlay}
        footer={<Pagination page={currentPage} total={matches.length} onChange={setPage} />}
      >
        <Table>
          <TableHeader>
            <tr>
              <TableHead>工具</TableHead>
              <TableHead>素材</TableHead>
              <TableHead>状态</TableHead>
              <TableHead className="text-right">操作</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {matches.slice(currentPage * 20, (currentPage + 1) * 20).map((slot) => (
              <tr key={slot.key}>
                <TableRowHeader>{slot.tool}</TableRowHeader>
                <TableCell>
                  <div className="flex items-center gap-3">
                    <MediaPreview slot={slot} src={previewSource(slot, catalog)} compact />
                    <span>{slot.label}</span>
                  </div>
                </TableCell>
                <TableCell>
                  <StatusBadge tone={catalog?.files[slot.key] ? 'accent' : 'neutral'}>
                    {catalog?.files[slot.key] ? '已自定义' : '默认素材'}
                  </StatusBadge>
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={!catalog || query.isError}
                    aria-label={`编辑${slot.tool}的${slot.label}`}
                    onClick={() => {
                      setSaved('')
                      setEditing(slot)
                    }}
                  >
                    <Pencil className="size-3.5" aria-hidden />
                  </Button>
                </TableCell>
              </tr>
            ))}
          </TableBody>
        </Table>
      </AdminTablePanel>
      {editing && catalog && (
        <MediaEditor
          key={editing.key}
          slot={editing}
          catalog={catalog}
          close={() => setEditing(undefined)}
          onSaved={(result) => {
            client.setQueryData(toolMediaQueryKey, result)
            setSaved(`${editing.tool}的${editing.label}已保存`)
            setEditing(undefined)
          }}
        />
      )}
    </>
  )
}

function previewSource(slot: ToolMediaSlot, catalog: ToolMediaCatalog | undefined) {
  return webHref(toolMediaSource(catalog, slot.key, slot.fallback))
}

function MediaPreview({
  slot,
  src,
  compact = false,
}: {
  slot: ToolMediaSlot
  src: string
  compact?: boolean
}) {
  const size = compact ? 'h-9 w-14 shrink-0' : 'max-h-64 w-full'
  const className = `${size} rounded-admin-tile bg-field object-contain`
  if (slot.kind === 'video')
    return (
      <video
        key={src}
        src={src}
        controls={!compact}
        muted
        playsInline
        preload={compact ? 'none' : 'metadata'}
        aria-label={slot.label}
        className={className}
      />
    )
  return (
    <img
      src={src}
      alt={compact ? '' : slot.label}
      loading={compact ? 'lazy' : 'eager'}
      className={className}
    />
  )
}

function MediaEditor({
  slot,
  catalog,
  close,
  onSaved,
}: {
  slot: ToolMediaSlot
  catalog: ToolMediaCatalog
  close: () => void
  onSaved: (result: ToolMediaCatalog) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const inputId = useId()
  const [initial] = useState(catalog)
  const [draft, setDraft] = useState<{ file: File; preview: string }>()
  const [reset, setReset] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [blocked, setBlocked] = useState(false)
  const video = slot.kind === 'video'
  const format = video ? 'MP4，最多 64 MiB' : 'PNG、JPEG 或 WebP，最多 8 MiB'
  const accept = video ? 'video/mp4' : 'image/png,image/jpeg,image/webp'
  const customized = Boolean(initial.files[slot.key])
  const stale = catalog.version !== initial.version
  const dirty = !!draft || reset
  const preview = draft?.preview ?? previewSource(slot, reset ? undefined : initial)

  useEffect(
    () => () => {
      if (draft) URL.revokeObjectURL(draft.preview)
    },
    [draft],
  )

  function select(file: File | undefined) {
    setError('')
    setDraft(undefined)
    if (!file) return
    setReset(false)
    if (
      file.size === 0 ||
      file.size > (video ? 64 : 8) * 1024 * 1024 ||
      !accept.split(',').includes(file.type)
    ) {
      setError(`请选择${format}的文件`)
      if (input.current) input.current.value = ''
      return
    }
    setDraft({ file, preview: URL.createObjectURL(file) })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || blocked || stale || !dirty) return
    setBusy(true)
    setError('')
    try {
      onSaved(await saveToolMedia(slot.key, initial.version, draft?.file ?? null))
    } catch (cause) {
      setBlocked(!(cause instanceof APIError) || cause.status === 409 || cause.status >= 500)
      setError(cause instanceof Error ? cause.message : '保存失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <EditorDialog
      title={`${slot.tool} · ${slot.label}`}
      size="md"
      dirty={dirty}
      busy={busy}
      close={close}
    >
      <form
        aria-label={`编辑${slot.label}`}
        action={toolMediaAction(slot.key)}
        method="post"
        encType="multipart/form-data"
        onSubmit={(event) => void submit(event)}
        className="flex min-h-0 flex-1 flex-col"
      >
        <EditorBody className="space-y-3">
          <MediaPreview slot={slot} src={preview} />
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor={inputId}
              className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border border-border px-3 focus-within:ring-1 focus-within:ring-ring"
            >
              <Upload className="size-3.5" aria-hidden />
              {video ? '选择本地视频' : '选择本地图片'}
              <input
                ref={input}
                id={inputId}
                name="file"
                type="file"
                accept={accept}
                className="sr-only"
                aria-describedby={`${inputId}-format`}
                disabled={busy || stale || blocked}
                onChange={(event) => select(event.target.files?.[0])}
              />
            </label>
            {customized && (
              <Button
                type="button"
                variant="ghost"
                disabled={busy || stale || blocked}
                onClick={() => {
                  if (input.current) input.current.value = ''
                  setDraft(undefined)
                  setReset(true)
                  setError('')
                }}
              >
                恢复默认
              </Button>
            )}
          </div>
          <p id={`${inputId}-format`} className="text-muted-foreground">
            {format}
          </p>
          {draft && <p className="break-all text-soft">{draft.file.name}</p>}
          {reset && (
            <p role="status" className="text-soft">
              保存后恢复默认素材
            </p>
          )}
          <AdminError error={stale ? '配置已有变更，请关闭后重新读取' : error} />
        </EditorBody>
        <EditorFooter>
          <EditorCancel disabled={busy} />
          <PrimaryButton type="submit" disabled={busy || stale || blocked || !dirty}>
            {busy ? '保存中…' : '保存'}
          </PrimaryButton>
        </EditorFooter>
      </form>
    </EditorDialog>
  )
}
