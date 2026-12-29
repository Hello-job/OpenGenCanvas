import { useState } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { X } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { useAnimatedSidebar } from '@/components/ui/beui/animated-sidebar'
import { videoExampleFile, videoExamples } from '@opengencanvas/client/lib/video-examples'
import { useToolMedia } from '@/lib/media/hooks/use-tool-media'
import type { useVideoInput } from '@/lib/media/hooks/use-video-input'
import type { VideoAsset } from '@/types/video-tool'
import { VideoInput } from '@/components/media/references/video-input'
import { ToolCatalog } from '@/pages/tools/catalog'
import { cn } from '@opengencanvas/ui/lib/utils'
export function VideoEntryDialog({
  title,
  cover,
  confirmSelection = false,
  userId,
  scopeId,
  upload,
  disabled,
  onPick,
}: {
  confirmSelection?: boolean
  cover?: string
  title: string
  userId: string
  scopeId: string
  upload: ReturnType<typeof useVideoInput>
  disabled: boolean
  onPick: (v?: VideoAsset) => void
}) {
  const navigate = useNavigate()
  const category = useSearch({ strict: false, select: (s) => s.category })
  const sidebar = useAnimatedSidebar()
  const inset = sidebar.open ? 'md:left-60' : 'md:left-16'
  const [example, setExample] = useState(0)
  const ex = videoExamples[example]
  const media = useToolMedia()
  const slot = `example.video-generator.${ex.id}`
  const playback = media(`${slot}.video`, videoExampleFile(ex))
  return (
    <>
      <div inert className="px-5 py-8">
        <ToolCatalog category={category ?? '视频'} scopeId={scopeId} />
      </div>
      <Dialog.Root
        open
        onOpenChange={(open) => {
          if (!open && !upload.busy)
            void navigate({
              to: '/ai-tools',
              search: { scopeId, category: category ?? '视频' },
              replace: true,
            })
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay
            className={cn('fixed inset-0 z-40 bg-workspace/85 backdrop-blur-xl', inset)}
          />
          <Dialog.Content
            aria-describedby={undefined}
            className={cn(
              'fixed inset-0 z-50 flex flex-col overflow-y-auto p-4 text-sm outline-none',
              inset,
            )}
          >
            <Dialog.Close asChild>
              <IconButton
                aria-label="关闭视频工具"
                disabled={upload.busy}
                className="absolute top-4 right-4 bg-accent"
              >
                <X />
              </IconButton>
            </Dialog.Close>
            <div className="mx-auto my-auto flex w-full max-w-[600px] flex-col items-center gap-5">
              <div className="group relative w-[360px] max-w-full">
                {cover ? (
                  <img
                    src={media('example.video-retake.preview', cover)}
                    alt=""
                    width={360}
                    height={203}
                    className="aspect-video w-full rounded-2xl object-cover"
                  />
                ) : (
                  <>
                    <video
                      key={playback}
                      src={playback}
                      poster={media(`${slot}.poster`, ex.cover)}
                      controls
                      muted
                      playsInline
                      aria-label={ex.name}
                      className="aspect-video w-full rounded-2xl object-cover"
                    />
                    <div className="absolute inset-x-2 top-2 flex justify-between gap-2 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                      <Button
                        variant="secondary"
                        size="sm"
                        className="bg-black/70 text-white hover:bg-black/85"
                        disabled={upload.busy}
                        onClick={() => setExample((example + 1) % videoExamples.length)}
                      >
                        切换示例
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        className="bg-black/70 text-white hover:bg-black/85"
                        disabled={disabled || upload.busy}
                        onClick={() => void upload.upload(ex)}
                      >
                        使用示例视频
                      </Button>
                    </div>
                  </>
                )}
              </div>
              <Dialog.Title className="font-semibold">{title}</Dialog.Title>
              <div className="w-full">
                <VideoInput
                  userId={userId}
                  scopeId={scopeId}
                  upload={upload}
                  disabled={disabled}
                  onChange={onPick}
                  confirmSelection={confirmSelection}
                  label="原视频"
                  entry
                />
              </div>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  )
}
