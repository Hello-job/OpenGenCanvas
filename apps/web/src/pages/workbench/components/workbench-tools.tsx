import { Link } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { ImageIcon, VideoIcon, CanvasIcon } from '@opengencanvas/ui/components/icons/product-icons'
import { ToolCatalog } from '@/pages/tools/catalog'

const modeLink =
  'flex min-h-9 items-center gap-2 rounded-full bg-field px-4 text-sm hover:bg-nav-active focus-visible:outline-offset-2'

export function WorkbenchTools({ scopeId }: { scopeId?: string }) {
  return (
    <section className="mb-10" aria-label="创作工具">
      <nav aria-label="创作模式" className="mx-auto mb-10 flex flex-wrap justify-center gap-2">
        <Link to="/tools/image-generator" search={{ scopeId }} className={modeLink}>
          <ImageIcon aria-hidden className="size-3.5" />
          图片生成
        </Link>
        <Link to="/tools/video-generator" search={{ scopeId }} className={modeLink}>
          <VideoIcon aria-hidden className="size-3.5" />
          视频生成
        </Link>
        <Link to="/canvas" search={{ scopeId }} className={modeLink}>
          <CanvasIcon aria-hidden className="size-3.5" />
          画布
        </Link>
      </nav>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-medium">AI 工具</h2>
        <Link
          to="/ai-tools"
          search={{ scopeId }}
          className="flex min-h-8 items-center gap-1 px-2 text-sm text-soft hover:text-foreground"
        >
          查看全部
          <ChevronRight aria-hidden className="size-3.5" />
        </Link>
      </div>
      <ToolCatalog scopeId={scopeId} featured />
    </section>
  )
}
