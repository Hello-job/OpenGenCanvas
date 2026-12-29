import { StatusBadge } from '@/pages/admin/components/status-badge'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import {
  AdminToolbar,
  AdminSearch,
  AdminTablePanel,
  AdminRefresh,
} from '@/pages/admin/components/list-layout'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRowHeader,
} from '@/components/ui/table'
import { Pencil, Sparkles } from 'lucide-react'
import { skillCategoryOptionIcon } from '@/pages/admin/components/option-icons'
import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input, Textarea } from '@/components/ui/beui/input'
import { FormSelect as Select } from '@/components/ui/form-select'
import { Switch } from '@opengencanvas/ui/components/ui/beui/switch'
import { AdminError } from '@/pages/admin/components/request-error'
import { AdminField } from '@/pages/admin/components/form-fields'
import { AdminHeading } from '@/pages/admin/components/page-heading'
import {
  EditorBody,
  EditorDialog,
  EditorFooter,
  EditorCancel,
} from '@/pages/admin/components/editor-dialog'
import { Pagination } from '@/pages/admin/components/pagination'
import { useAdminCreativeSkills } from './hooks/use-admin-creative-skills'
import { updateSkillPresentation } from './services/creative-skills'
import { skillCategories, skillCategoryLabel } from './constants/creative-skills'
import { SkillCover } from '@opengencanvas/ui/components/skills/skill-cover'
import type { AdminCreativeSkill, SkillPresentationInput } from '@opengencanvas/client/types/agent'

export function CreativeSkillsAdmin() {
  const query = useAdminCreativeSkills()
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const [page, setPage] = useState(0)
  const [editing, setEditing] = useState<AdminCreativeSkill | null>(null)
  const [saved, setSaved] = useState('')
  const matches = (query.data?.skills ?? []).filter(
    (skill) =>
      (category === 'all' || skill.category === category) &&
      `${skill.name} ${skill.id} ${skill.description}`.toLowerCase().includes(search.toLowerCase()),
  )
  const currentPage = Math.min(page, Math.max(0, Math.ceil(matches.length / 20) - 1))
  return (
    <>
      <AdminHeading title="创作技能">
        <AdminRefresh disabled={query.isFetching} onClick={() => void query.refetch()} />
      </AdminHeading>
      <AdminToolbar>
        <AdminSearch
          aria-label="搜索技能"
          placeholder="搜索技能"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value)
            setPage(0)
          }}
        />
        <Select
          className="h-9"
          aria-label="技能分类"
          renderOptionIcon={skillCategoryOptionIcon}
          value={category}
          onValueChange={(nextValue) => {
            setCategory(nextValue)
            setPage(0)
          }}
        >
          <option value="all">全部分类</option>
          {skillCategories.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </Select>
      </AdminToolbar>
      <AdminError
        error={query.isError ? '技能读取失败，暂不可编辑' : ''}
        retry={() => void query.refetch()}
      />
      {saved && (
        <p role="status" className="mb-3 text-soft">
          {saved}
        </p>
      )}
      <AdminTablePanel
        label="创作技能"
        loading={query.isPending}
        empty={!matches.length && !query.isError}
        icon={Sparkles}
        footer={<Pagination page={currentPage} total={matches.length} onChange={setPage} />}
      >
        <Table>
          <TableHeader>
            <tr>
              <TableHead>技能</TableHead>
              <TableHead>分类</TableHead>
              <TableHead>精选</TableHead>
              <TableHead className="w-20 text-right">操作</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {matches.slice(currentPage * 20, (currentPage + 1) * 20).map((skill) => (
              <tr key={skill.id}>
                <TableRowHeader>
                  <span className="flex items-center gap-3">
                    <SkillCover
                      url={skill.coverUrl}
                      name={skill.name}
                      className="rounded-admin-tile w-14 shrink-0 [&_svg]:size-3.5"
                    />
                    <span className="max-w-[min(16rem,40vw)] truncate" title={skill.name}>
                      {skill.name}
                    </span>
                  </span>
                </TableRowHeader>
                <TableCell>{skillCategoryLabel(skill.category)}</TableCell>
                <TableCell>
                  {skill.featured ? <StatusBadge tone="accent">是</StatusBadge> : '—'}
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`配置 ${skill.name}`}
                    disabled={query.isError || query.isFetching}
                    onClick={() => {
                      setEditing(skill)
                      setSaved('')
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
      {editing && (
        <SkillEditor
          key={`${editing.id}:${editing.version}`}
          skill={editing}
          stale={query.isError}
          onClose={() => setEditing(null)}
          onSaved={(skill) => {
            setEditing(null)
            setSaved(`${skill.name}已保存`)
          }}
        />
      )}
    </>
  )
}

function SkillEditor({
  skill,
  stale,
  onClose,
  onSaved,
}: {
  skill: AdminCreativeSkill
  stale: boolean
  onClose: () => void
  onSaved: (skill: AdminCreativeSkill) => void
}) {
  const client = useQueryClient()
  const initial: SkillPresentationInput = {
    version: skill.version,
    description: skill.description,
    coverUrl: skill.coverUrl ?? '',
    category: skill.category ?? 'general',
    featured: skill.featured ?? false,
  }
  const [draft, setDraft] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [needsReload, setNeedsReload] = useState(false)
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial)
  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy || stale || needsReload) return
    setBusy(true)
    setError('')
    try {
      const saved = await updateSkillPresentation(skill.id, draft)
      await Promise.all([
        client.invalidateQueries({ queryKey: ['admin-creative-skills'] }),
        client.invalidateQueries({ queryKey: ['creative-skills'] }),
      ])
      onSaved(saved)
    } catch (error) {
      setError(error instanceof Error ? error.message : '保存失败')
      // A rejected/unknown write requires an explicit reload; never replay configuration writes.
      setNeedsReload(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <EditorDialog title={skill.name} dirty={dirty} busy={busy} close={onClose}>
      <form
        method="post"
        onSubmit={(event) => void save(event)}
        className="flex min-h-0 flex-1 flex-col"
      >
        <EditorBody>
          <SkillCover url={draft.coverUrl} name={skill.name} className="rounded-admin-tile mb-4" />
          <AdminField htmlFor="skill-cover">
            封面地址
            <Tooltip content="公开 HTTPS 图片或内置封面路径，不含查询参数；留空显示占位图。">
              <Input
                id="skill-cover"
                value={draft.coverUrl}
                disabled={busy}
                maxLength={2048}
                placeholder="https://… 或 /skill-covers/…"
                onChange={(event) => setDraft({ ...draft, coverUrl: event.target.value })}
              />
            </Tooltip>
          </AdminField>
          <AdminField htmlFor="skill-description">
            描述
            <Textarea
              id="skill-description"
              rows={5}
              required
              maxLength={1000}
              value={draft.description}
              disabled={busy}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            />
          </AdminField>
          <AdminField htmlFor="skill-category">
            分类
            <Select
              id="skill-category"
              value={draft.category}
              disabled={busy}
              onValueChange={(nextValue) =>
                setDraft({
                  ...draft,
                  category: nextValue as SkillPresentationInput['category'],
                })
              }
              aria-label="分类"
              renderOptionIcon={skillCategoryOptionIcon}
            >
              {skillCategories.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </Select>
          </AdminField>
          <div className="flex items-center justify-between">
            <span>精选</span>
            <Switch
              ariaLabel="精选"
              checked={draft.featured}
              disabled={busy}
              onCheckedChange={(featured) => setDraft({ ...draft, featured })}
            />
          </div>
          <AdminError error={error || (stale ? '读取失败，请重新加载后再保存' : '')} />
          {needsReload && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void client.invalidateQueries({ queryKey: ['admin-creative-skills'] })
                onClose()
              }}
            >
              关闭并重新加载
            </Button>
          )}
        </EditorBody>
        <EditorFooter>
          <EditorCancel disabled={busy} />
          <Button
            variant="outline"
            disabled={busy || !dirty}
            onClick={() => {
              setDraft(initial)
              setError('')
            }}
          >
            撤销修改
          </Button>
          <Button type="submit" disabled={busy || !dirty || stale || needsReload}>
            {busy ? '保存中…' : '保存'}
          </Button>
        </EditorFooter>
      </form>
    </EditorDialog>
  )
}
