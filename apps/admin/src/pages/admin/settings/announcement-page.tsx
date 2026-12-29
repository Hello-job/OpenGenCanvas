import { Megaphone, CalendarClock, CalendarCheck, Pencil } from 'lucide-react'
import { AnnouncementBar } from '@opengencanvas/ui/components/platform/announcement-bar'
import { SettingsOverview } from '../components/overview'
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { AnnouncementSetting } from '@opengencanvas/client/types/announcement'
import { PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import { usePlatformSetting } from './hooks/use-platform-setting'
import { announcementDateInput } from './utils/schedule'
import { AnnouncementEditor } from './components/announcement/announcement-editor'
import { AdminRefresh } from '@/pages/admin/components/list-layout'
import { AdminError } from '@/pages/admin/components/request-error'
import { AdminHeading } from '@/pages/admin/components/page-heading'

const statusLabels: Record<AnnouncementSetting['status'], string> = {
  disabled: '已停用',
  scheduled: '待生效',
  active: '展示中',
  expired: '已结束',
}

export function AnnouncementPage() {
  const query = usePlatformSetting('announcement')
  const client = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState(false)
  const setting = query.data
  const announcement = setting?.announcement
  const rows =
    setting && announcement
      ? [
          { label: '状态', overview: true, icon: Megaphone, value: statusLabels[setting.status] },
          { label: '按钮文字', value: announcement.link?.label ?? '—' },
          { label: '跳转链接', value: announcement.link?.href ?? '—' },
          {
            label: '开始时间（UTC+8）',
            overview: true,
            icon: CalendarClock,
            value: announcementDateInput(announcement.startsAt).replace('T', ' ') || '立即',
          },
          {
            label: '结束时间（UTC+8）',
            overview: true,
            icon: CalendarCheck,
            value: announcementDateInput(announcement.endsAt).replace('T', ' ') || '—',
          },
          { label: '允许关闭', value: announcement.dismissible ? '是' : '否' },
          { label: '样式', value: announcement.style === 'gradient' ? '渐变' : '中性' },
        ]
      : []
  return (
    <>
      <AdminHeading title="顶部公告">
        <AdminRefresh
          disabled={query.isFetching || editing}
          onClick={() => {
            setSaved(false)
            void query.refetch()
          }}
        />
        <PrimaryButton
          disabled={!setting || query.isError || query.isFetching}
          onClick={() => {
            setSaved(false)
            setEditing(true)
          }}
        >
          <Pencil className="size-3.5" aria-hidden />
          编辑
        </PrimaryButton>
      </AdminHeading>
      <AdminError error={query.error?.message ?? ''} retry={() => void query.refetch()} />
      {saved && (
        <p role="status" className="mb-4 text-soft">
          已保存
        </p>
      )}
      {(query.isPending || setting) && (
        <SettingsOverview label="顶部公告" rows={rows} loading={query.isPending}>
          {announcement?.message && (
            <div className="mb-2 overflow-hidden rounded-menu">
              <AnnouncementBar content={announcement} />
            </div>
          )}
        </SettingsOverview>
      )}
      {editing && setting && (
        <AnnouncementEditor
          saved={setting}
          close={() => {
            setEditing(false)
            void query.refetch()
          }}
          onSaved={(result) => {
            client.setQueryData(['platform-setting', 'announcement'], result)
            setEditing(false)
            setSaved(true)
          }}
        />
      )}
    </>
  )
}
