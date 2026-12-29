import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useContext, useState } from 'react'
import { Download, ImagePlus, ImageOff } from 'lucide-react'
import { ReferenceFocusContext } from '@/pages/canvas/components/context'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Button, ButtonLink } from '@opengencanvas/ui/components/ui/beui/button/base'
import { useAgentImageResult } from '@/pages/agent/hooks/use-agent-image-result'
import type { AgentMediaRequest } from '@opengencanvas/client/types/agent'

export function AgentImageResult({
  request,
  stale,
}: {
  request: AgentMediaRequest
  stale: boolean
}) {
  const result = useAgentImageResult(request)
  const focus = useContext(ReferenceFocusContext)
  const [failedURL, setFailedURL] = useState('')
  const asset = request.generation?.result
  if (!asset) return null
  const thumbnail =
    failedURL === asset.url ? (
      <ImageOff aria-hidden="true" className="size-3.5 text-soft" />
    ) : (
      <img
        src={asset.url}
        alt={request.prompt}
        loading="lazy"
        className="size-full object-cover"
        onError={() => setFailedURL(asset.url)}
      />
    )
  const label =
    failedURL === asset.url
      ? '缩略图加载失败，打开图片'
      : result.nodeId
        ? '定位到画布中的图片'
        : '查看图片'
  return (
    <div className="group/result relative size-full">
      {result.nodeId && focus ? (
        <Button
          variant="ghost"
          className="size-full overflow-hidden rounded-lg border border-line bg-muted p-0"
          aria-label={label}
          onClick={() => focus(result.nodeId!)}
        >
          {thumbnail}
        </Button>
      ) : (
        <ButtonLink
          variant="ghost"
          className="size-full overflow-hidden rounded-lg border border-line bg-muted p-0"
          aria-label={label}
          href={asset.url}
          target="_blank"
          rel="noreferrer"
        >
          {thumbnail}
        </ButtonLink>
      )}
      <div className="pointer-events-none absolute right-0 bottom-0 flex text-white opacity-0 group-focus-within/result:pointer-events-auto group-focus-within/result:opacity-100 group-hover/result:pointer-events-auto group-hover/result:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100">
        <ButtonLink
          variant="ghost"
          size="icon"
          className="size-8 text-white hover:bg-transparent hover:text-white"
          aria-label="下载图片"
          href={`${asset.url}?download=1`}
          download
        >
          <span className="grid size-6 place-items-center rounded-[var(--radius-control)] bg-black/70">
            <Download className="size-3.5" />
          </span>
        </ButtonLink>
        {!result.nodeId && result.inCanvas && (
          <IconButton
            aria-label="加入画布"
            className="size-8 text-white hover:bg-transparent hover:text-white"
            disabled={stale || result.busy || !result.writable}
            onClick={() => void result.add()}
          >
            <span className="grid size-6 place-items-center rounded-[var(--radius-control)] bg-black/70">
              {result.busy ? <Spinner aria-hidden /> : <ImagePlus className="size-3.5" />}
            </span>
          </IconButton>
        )}
      </div>
      {result.error && <FormError>{result.error}</FormError>}
    </div>
  )
}
