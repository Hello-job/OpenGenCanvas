import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { CreditPriceModel } from '@opengencanvas/client/types/credits'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { FormSelect } from '@/components/ui/form-select'
import { Input } from '@/components/ui/beui/input'
import { savePlatformSales, type PlatformSales } from '../../services/sales'
import { AdminField } from '@/pages/admin/components/form-fields'
import { EditorBody, EditorDialog, EditorFooter } from '@/pages/admin/components/editor-dialog'

export function PlatformSalesEditor({
  initial,
  prices,
  close,
  saved,
}: {
  initial: PlatformSales
  prices: CreditPriceModel[]
  close: () => void
  saved: () => void
}) {
  const [draft, set] = useState(initial)
  const confirm = useAppConfirmation()
  const write = useMutation({ mutationFn: savePlatformSales, retry: false, onSuccess: saved })
  const conflict = write.error instanceof APIError && write.error.status === 409
  const dirty = JSON.stringify(initial) !== JSON.stringify(draft)
  const names = new Map(
    prices.map(({ model, connectionName }) => [
      model.id,
      model.name + (connectionName ? ' · ' + connectionName : ''),
    ]),
  )
  return (
    <EditorDialog title="平台倍率" size="md" dirty={dirty} busy={write.isPending} close={close}>
      <form
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(e) => {
          e.preventDefault()
          if (!conflict && !write.isPending && dirty) write.mutate(draft)
        }}
      >
        <EditorBody>
          <fieldset className="grid gap-3" disabled={write.isPending || conflict}>
            <AdminField>
              默认倍率（基点）
              <Input
                type="number"
                required
                min={1}
                max={1000000}
                value={draft.multiplierBps || ''}
                onChange={(e) => set({ ...draft, multiplierBps: Number(e.target.value) })}
              />
            </AdminField>
            <FormSelect
              aria-label="添加平台模型倍率"
              value="none"
              onValueChange={(id) => {
                if (id !== 'none')
                  set({ ...draft, models: { ...draft.models, [id]: draft.multiplierBps } })
              }}
            >
              <option value="none">添加模型倍率</option>
              {[...names]
                .filter(([id]) => !draft.models[id])
                .map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
            </FormSelect>
            {Object.entries(draft.models).map(([id, v]) => (
              <div key={id} className="flex items-end gap-2">
                <AdminField>
                  {names.get(id) ?? id}（基点）
                  <Input
                    type="number"
                    required
                    min={1}
                    max={1000000}
                    value={v || ''}
                    onChange={(e) =>
                      set({ ...draft, models: { ...draft.models, [id]: Number(e.target.value) } })
                    }
                  />
                </AdminField>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    const models = { ...draft.models }
                    delete models[id]
                    set({ ...draft, models })
                  }}
                >
                  移除
                </Button>
              </div>
            ))}
            <FormError>{write.error?.message}</FormError>
          </fieldset>
        </EditorBody>
        <EditorFooter>
          {conflict && (
            <Button
              type="button"
              onClick={async () => {
                if (
                  await confirm({
                    title: '放弃草稿并重新载入？',
                    cancelLabel: '取消',
                    confirmLabel: '重新载入',
                  })
                )
                  saved()
              }}
            >
              重新载入
            </Button>
          )}
          <Button type="submit" disabled={conflict || !dirty || write.isPending}>
            保存
          </Button>
        </EditorFooter>
      </form>
    </EditorDialog>
  )
}
