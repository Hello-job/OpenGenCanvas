import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { LayerScene } from '@/pages/canvas/components/nodes/image/layers/scene'
import { downloadBlob } from '@/lib/media/download'
import { composeLayers } from '@/pages/canvas/editor/image/layers/compose'
import type { LayerComposition } from '@/pages/canvas/editor/image/layers/document'

export function LayerResult({ composition }: { composition: LayerComposition }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function download() {
    setBusy(true)
    setError('')
    try {
      downloadBlob(await composeLayers(composition), 'OpenGenCanvas-' + composition.taskId + '.png')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '图层下载失败')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <div
        className="mx-auto w-full overflow-hidden rounded-lg"
        style={{
          aspectRatio: composition.width / composition.height,
          maxWidth: (320 * composition.width) / composition.height,
        }}
      >
        <LayerScene doc={composition} />
      </div>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => void download()}>
        <Download className="size-3.5" />
        下载合成图
      </Button>
      {error && <FormError>{error}</FormError>}
    </>
  )
}
