import { FieldError } from '@opengencanvas/ui/components/ui/field-error'
import { useId, useRef, useState, type FormEvent } from 'react'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { AnnouncementSetting } from '@opengencanvas/client/types/announcement'
import { AnnouncementBar } from '@opengencanvas/ui/components/platform/announcement-bar'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Switch } from '@opengencanvas/ui/components/ui/beui/switch'
import { PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import { Input } from '@/components/ui/beui/input'
import { FormSelect } from '@/components/ui/form-select'
import { announcementDateInput, announcementInstant } from '../../utils/schedule'
import { AdminError } from '@/pages/admin/components/request-error'
import { AdminField } from '@/pages/admin/components/form-fields'
import {
  EditorBody,
  EditorCancel,
  EditorDialog,
  EditorFooter,
} from '@/pages/admin/components/editor-dialog'
import { saveAnnouncement } from '../../services/platform-settings'

export function AnnouncementEditor({
  saved,
  close,
  onSaved,
}: {
  saved: AnnouncementSetting
  close: () => void
  onSaved: (value: AnnouncementSetting) => void
}) {
  const initial = {
    ...saved.announcement,
    startsAt: announcementDateInput(saved.announcement.startsAt),
    endsAt: announcementDateInput(saved.announcement.endsAt),
    label: saved.announcement.link?.label ?? '',
    href: saved.announcement.link?.href ?? '',
  }
  const [draft, setDraft] = useState(initial)
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [error, setError] = useState('')
  const [dateError, setDateError] = useState(false)
  const errorId = useId()
  const previewId = useId()
  const endInput = useRef<HTMLInputElement>(null)
  const dirty = JSON.stringify(initial) !== JSON.stringify(draft)
  const label = draft.label.trim()
  const href = draft.href.trim()
  const content = {
    message: draft.message.trim(),
    dismissible: draft.dismissible,
    style: draft.style,
    link: label || href ? { label, href } : null,
  }
  const set = <K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) => {
    setDraft((current) => ({ ...current, [key]: value }))
    setError('')
    setDateError(false)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || blocked || !dirty) return
    const startsAt = announcementInstant(draft.startsAt, saved.announcement.startsAt)
    const endsAt = announcementInstant(draft.endsAt, saved.announcement.endsAt)
    if (startsAt && endsAt && Date.parse(startsAt) >= Date.parse(endsAt)) {
      setDateError(true)
      endInput.current?.focus()
      return
    }
    setBusy(true)
    setError('')
    try {
      const announcement = { ...content, enabled: draft.enabled, startsAt, endsAt }
      onSaved(await saveAnnouncement({ version: saved.version, announcement }))
    } catch (cause) {
      if (cause instanceof APIError && cause.status === 400) {
        setError('请核对文案和按钮文字。跳转链接需为站内路径或 HTTPS 地址。')
      } else {
        setBlocked(true)
        setError(
          cause instanceof APIError && cause.status === 409
            ? cause.message
            : '保存结果待核对，请关闭编辑后重新载入。',
        )
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <EditorDialog title="顶部公告" dirty={dirty} busy={busy} close={close}>
      <form method="post" onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
        <EditorBody>
          <fieldset disabled={busy || blocked} className="min-w-0">
            <div className="mb-4 flex flex-wrap gap-x-6 gap-y-3 rounded-control bg-field px-3 py-2.5">
              <Switch
                label="启用"
                checked={draft.enabled}
                onCheckedChange={(v) => set('enabled', v)}
              />
              <Switch
                label="允许关闭"
                checked={draft.dismissible}
                onCheckedChange={(v) => set('dismissible', v)}
              />
            </div>
            <AdminField>
              公告文案
              <Input
                value={draft.message}
                maxLength={80}
                required={draft.enabled}
                onChange={(event) => set('message', event.target.value)}
              />
            </AdminField>
            <div className="admin-field-pair">
              <AdminField>
                按钮文字
                <Input
                  value={draft.label}
                  maxLength={20}
                  required={!!href}
                  onChange={(event) => set('label', event.target.value)}
                />
              </AdminField>
              <AdminField>
                跳转链接
                <Input
                  value={draft.href}
                  inputMode="url"
                  maxLength={2048}
                  required={!!label}
                  onChange={(event) => set('href', event.target.value)}
                />
              </AdminField>
              <AdminField>
                开始时间（UTC+8）
                <Input
                  type="datetime-local"
                  value={draft.startsAt}
                  max="9999-12-31T23:59"
                  onChange={(event) => set('startsAt', event.target.value)}
                />
              </AdminField>
              <div className="mb-4">
                <AdminField className="mb-0">
                  结束时间（UTC+8）
                  <Input
                    ref={endInput}
                    type="datetime-local"
                    value={draft.endsAt}
                    max="9999-12-31T23:59"
                    aria-invalid={dateError || undefined}
                    aria-describedby={dateError ? errorId : undefined}
                    onChange={(event) => set('endsAt', event.target.value)}
                  />
                </AdminField>
                {dateError && (
                  <FieldError id={errorId} className="mt-1.5">
                    结束时间必须晚于开始时间
                  </FieldError>
                )}
              </div>
            </div>
            <AdminField>
              样式
              <FormSelect
                aria-label="样式"
                value={draft.style}
                onValueChange={(value) =>
                  set('style', value === 'gradient' ? 'gradient' : 'neutral')
                }
              >
                <option value="neutral">中性</option>
                <option value="gradient">渐变</option>
              </FormSelect>
            </AdminField>
          </fieldset>
        </EditorBody>
        <EditorFooter>
          {error && (
            <div className="w-full">
              <AdminError error={error} />
            </div>
          )}
          <div id={previewId} hidden={!preview || !content.message} className="w-full">
            <AnnouncementBar
              content={{ ...content, link: content.link?.label && href ? content.link : null }}
            />
          </div>
          <Button
            variant="secondary"
            className="mr-auto"
            onClick={() => setPreview((open) => !open)}
            aria-expanded={preview && !!content.message}
            aria-controls={previewId}
            disabled={busy || !content.message}
          >
            预览
          </Button>
          <EditorCancel disabled={busy} />
          <PrimaryButton type="submit" disabled={busy || blocked || !dirty}>
            {busy ? '保存中…' : '保存'}
          </PrimaryButton>
        </EditorFooter>
      </form>
    </EditorDialog>
  )
}
