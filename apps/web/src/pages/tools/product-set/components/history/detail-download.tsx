import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { detailPageLayout, downloadDetailPage } from '@/lib/product-set/detail-export'
import type { ImageToolTask } from '@opengencanvas/client/types/image-tool'

export function DetailDownload({ task, tasks }: { task: ImageToolTask; tasks: ImageToolTask[] }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (task.productSet?.tool !== 'detail-page' || task.productSet.index !== 1) return null
  const batch = tasks.filter((item) => item.productSet?.batchId === task.productSet?.batchId)
  let ready = true
  try {
    detailPageLayout(batch)
  } catch {
    ready = false
  }
  return (
    <div className="px-3 pb-3">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={!ready || busy}
        onClick={() => {
          setBusy(true)
          setError('')
          void downloadDetailPage(batch)
            .catch((cause: unknown) =>
              setError(cause instanceof Error ? cause.message : '导出失败'),
            )
            .finally(() => setBusy(false))
        }}
      >
        {busy ? <Spinner aria-hidden /> : <Download className="size-3.5" />}
        下载长图
      </Button>
      <FormError>{error}</FormError>
    </div>
  )
}
