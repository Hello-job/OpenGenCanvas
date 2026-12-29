import { modelIconKeys } from '@opengencanvas/client/lib/models/icons'
import { FormSelect } from '@/components/ui/form-select'
import { useState } from 'react'
import { Input } from '@/components/ui/beui/input'
import { AdminError } from '@/pages/admin/components/request-error'
import { AdminField } from '@/pages/admin/components/form-fields'
import {
  EditorBody,
  EditorCancel,
  EditorDialog,
  EditorFooter,
} from '@/pages/admin/components/editor-dialog'
import { PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import { modelSaveError } from '../../services/model-admin'
import type { Published } from '../../types'

export function ModelTags({
  row,
  busy,
  close,
  save,
}: {
  row: Published
  busy: boolean
  close: () => void
  save: (tags: string[], icon: string, description: string) => Promise<void>
}) {
  const initial = (row.tags ?? []).join('，')
  const originalIcon = row.displayIcon ?? ''
  const originalDescription = row.displayDescription ?? ''
  const [icon, setIcon] = useState(originalIcon)
  const [description, setDescription] = useState(originalDescription)
  const [value, setValue] = useState(initial)
  const [failure, setFailure] = useState('')
  const [blocked, setBlocked] = useState(false)
  const dirty = value !== initial || icon !== originalIcon || description !== originalDescription
  return (
    <EditorDialog
      title={`${row.name} · 展示设置`}
      size="md"
      dirty={dirty}
      busy={busy}
      close={close}
    >
      <form
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault()
          if (busy || !dirty || failure || blocked) return
          const tags = value.trim() ? value.split(/[,，]/).map((tag) => tag.trim()) : []
          if (
            tags.length > 8 ||
            tags.some((tag) => !tag || [...tag].length > 24) ||
            new Set(tags.map((tag) => tag.toLowerCase())).size !== tags.length
          ) {
            setFailure('标签最多 8 个，每个 1 至 24 个字符，不可重复')
            return
          }
          void save(tags, icon, description).catch((cause: unknown) => {
            const next = modelSaveError(cause, true)
            setBlocked(next.blocked)
            setFailure(next.blocked ? '型号版本已变化，请关闭后重新打开' : next.message)
          })
        }}
      >
        <EditorBody>
          <AdminField>
            <span>标签（逗号分隔）</span>
            <Input
              value={value}
              maxLength={200}
              disabled={busy || blocked}
              onChange={(event) => {
                setFailure('')
                setValue(event.target.value)
              }}
            />
          </AdminField>
          <AdminField>
            <span>模型系列</span>
            <FormSelect
              aria-label="模型系列"
              value={icon || 'auto'}
              disabled={busy || blocked}
              onValueChange={(next) => {
                setFailure('')
                setIcon(next === 'auto' ? '' : next)
              }}
            >
              <option value="auto">自动识别</option>
              {modelIconKeys.map((key) => (
                <option value={key} key={key}>
                  {key}
                </option>
              ))}
            </FormSelect>
          </AdminField>
          <AdminField>
            <span>模型描述</span>
            <Input
              value={description}
              maxLength={200}
              disabled={busy || blocked}
              onChange={(e) => {
                setFailure('')
                setDescription(e.target.value)
              }}
            />
          </AdminField>
          <AdminError error={failure} />
        </EditorBody>
        <EditorFooter>
          <EditorCancel disabled={busy} />
          <PrimaryButton type="submit" disabled={busy || !dirty || !!failure || blocked}>
            保存
          </PrimaryButton>
        </EditorFooter>
      </form>
    </EditorDialog>
  )
}
