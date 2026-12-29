import { GenerationCredits } from '@/components/credits/generation-credits'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import type { ImageToolReuse } from '@opengencanvas/client/types/image-tool'
import { getImageToolInput } from '@/lib/image-tool/services/image-tool'
import { imageToolIssue, imageToolReuseSettings } from '@/lib/image-tool/generation'
import { useToolGenerationQuote } from '@/hooks/use-tool-generation-quote'

export function RegenerateRegionEdit({
  userId,
  scopeId,
  taskId,
  model,
  disabled,
  onSubmit,
}: {
  userId: string
  scopeId: string
  taskId: string
  model?: ModelTemplate
  disabled: boolean
  onSubmit: (saved: ImageToolReuse) => void
}) {
  const original = useQuery({
    queryKey: ['smart-edit-original', userId, scopeId, taskId],
    queryFn: async ({ signal }) => {
      const saved = await getImageToolInput(scopeId, taskId, signal)
      return { saved, settings: imageToolReuseSettings(saved) }
    },
    retry: false,
  })
  const quoteInput = useMemo(() => {
    if (!original.data) return
    const { saved, settings } = original.data
    return {
      input: {
        scopeId,
        modelId: settings.modelId,
        templateRevision: settings.templateRevision,
        parameters: settings.parameters,
        prompt: saved.task.userPrompt ?? saved.task.prompt,
        inputAssetIds: saved.references.map((asset) => asset.id),
      },
      referenceCount: saved.references.length,
    }
  }, [original.data, scopeId])
  const issue =
    quoteInput &&
    imageToolIssue(
      model,
      original.data?.settings,
      quoteInput.input.prompt,
      quoteInput.referenceCount,
    )
  const { cost, estimatedCredits, quote, quoteEnabled, deferredCost } = useToolGenerationQuote(
    userId,
    quoteInput,
    !disabled && !issue,
  )
  const reason = original.error?.message || issue || (!deferredCost && quote.error?.message) || ''
  return (
    <>
      <div className="flex items-center gap-2">
        <GenerationCredits amount={estimatedCredits} description={cost} />
        <Button
          variant="brand"
          disabled={disabled || !quoteEnabled || (!quote.isSuccess && !deferredCost)}
          onClick={() => {
            if (original.data) onSubmit(original.data.saved)
          }}
        >
          重新生成
        </Button>
      </div>
      {reason && <Alert className="text-error">{reason}</Alert>}
    </>
  )
}
