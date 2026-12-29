import { billing } from '@/i18n/messages/billing'
import { useId, useRef, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { formatCredits, parseCredits } from '@opengencanvas/client/lib/credits/amount'
import { getAgentRunBudgetPreference, saveAgentRunBudgetPreference } from '@/pages/agent'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FieldError } from '@opengencanvas/ui/components/ui/field-error'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { usePanelNavigationGuard } from '@opengencanvas/ui/hooks/use-panel-navigation-guard'

export function AgentBudgetSetting({ userId }: { userId: string }) {
  const id = useId()
  const field = useRef<HTMLInputElement>(null)
  const pending = useRef(false)
  const [draft, setDraft] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const client = useQueryClient()
  const queryKey = ['agent-run-budget-preference', userId] as const
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => getAgentRunBudgetPreference(signal),
    retry: false,
  })
  usePanelNavigationGuard(
    () => !pending.current,
    () => pending.current,
  )

  const savedLimit = query.data?.runLimit ?? ''
  const savedText = savedLimit ? formatCredits(savedLimit) : ''
  const value = draft ?? savedText

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!query.data || query.isError || pending.current) return
    setSaveError('')
    let limit = ''
    try {
      if (value.trim()) limit = parseCredits(value.trim())
      if (limit === '0') throw new Error('整轮上限须大于零')
    } catch (error) {
      setFieldError(error instanceof Error ? error.message : '请输入有效积分')
      field.current?.focus()
      return
    }
    if (limit === savedLimit) {
      setDraft(null)
      return
    }
    pending.current = true
    setBusy(true)
    try {
      await client.cancelQueries({ queryKey })
      const preference = await saveAgentRunBudgetPreference(limit)
      client.setQueryData(queryKey, preference)
      void client.invalidateQueries({ queryKey: ['agent-budget', userId] })
      setDraft(null)
      setSaved(true)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : '保存失败，请重试')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return (
    <form
      aria-labelledby={`${id}-label`}
      className="mt-5 grid gap-2 border-t border-line px-2.5 pt-5 text-sm"
      method="post"
      action="/api/v1/agent/run-budget-preference"
      onSubmit={submit}
    >
      <label id={`${id}-label`} htmlFor={id} className="font-medium">
        Agent 整轮上限（积分）
      </label>
      <p id={`${id}-hint`} className="text-muted-foreground">
        {billing.hint}
      </p>
      {query.isError ? (
        <div className="flex items-center gap-3">
          <span role="status" className="text-destructive">
            读取积分上限失败
          </span>
          <Button type="button" size="sm" variant="ghost" onClick={() => void query.refetch()}>
            重试
          </Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              ref={field}
              id={id}
              name="runLimit"
              inputMode="decimal"
              autoComplete="off"
              className="w-48 max-w-full"
              value={value}
              placeholder={query.isPending ? '读取中' : '不另设上限'}
              disabled={query.isPending || busy}
              aria-invalid={Boolean(fieldError)}
              aria-describedby={fieldError ? `${id}-hint ${id}-error` : `${id}-hint`}
              onChange={(event) => {
                setDraft(event.target.value)
                setFieldError('')
                setSaveError('')
                setSaved(false)
              }}
            />
            <Button
              type="submit"
              size="sm"
              disabled={query.isPending || busy || value === savedText}
            >
              {busy ? '保存中' : '保存'}
            </Button>
            <span role="status" className="text-muted-foreground">
              {saved ? '已保存' : ''}
            </span>
          </div>
          <FieldError id={`${id}-error`}>{fieldError}</FieldError>
          <FormError>{saveError}</FormError>
        </>
      )}
    </form>
  )
}
