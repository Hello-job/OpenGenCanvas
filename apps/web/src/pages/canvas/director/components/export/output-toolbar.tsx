import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import { Camera, Check, Images } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { DirectorHistoryControls } from '@/pages/canvas/director/components/workspace/history-controls'
import { DirectorCameraShotGallery } from '@/pages/canvas/director/components/camera/camera-shot-gallery'
import { DirectorVideoExportMenu } from '@/pages/canvas/director/components/export/video-export-menu'
import type { DirectorVideoOptions } from '@/pages/canvas/director/rendering/capture'
import type { DirectorVideoExportStatus } from '@/pages/canvas/director/hooks/use-video-export'

export type DirectorOutputProps = {
  captureStatus: 'idle' | 'capturing' | 'done' | 'error'
  videoStatus: DirectorVideoExportStatus
  videoSupported: boolean
  onExport: (options: DirectorVideoOptions) => void
  onCapture: () => void
  onSendCameraShotToCanvas: (shotId: string) => Promise<boolean>
}

export function DirectorOutputToolbar({
  captureStatus,
  onCapture,
  onSendCameraShotToCanvas,
  videoStatus,
  videoSupported,
  onExport,
}: DirectorOutputProps) {
  const plan = useDirectorDeskSessionStore((state) => state.viewMode === 'plan')
  const captureName = {
    idle: '拍照',
    capturing: '正在拍照',
    done: '拍照已保存',
    error: '重试拍照',
  }[captureStatus]
  return (
    <div className="absolute top-1 right-2 z-30 flex items-center rounded-xl bg-panel p-1 shadow-panel sm:right-3">
      <DirectorHistoryControls />
      <Popover.Root>
        <Popover.Trigger asChild>
          <Button
            size="sm"
            variant="ghost"
            className="min-w-8 px-1.5 sm:px-2"
            aria-label="拍照素材"
            title="拍照素材"
          >
            <Images className="size-3.5 sm:hidden" />
            <span className="hidden sm:inline">拍照素材</span>
          </Button>
        </Popover.Trigger>
        <Popover.Content
          cornerRadius="menu"
          align="end"
          sideOffset={8}
          className="max-h-[65dvh] w-72 overflow-y-auto rounded-xl border border-border bg-panel p-3 shadow-panel"
        >
          <DirectorCameraShotGallery onSendToCanvas={onSendCameraShotToCanvas} />
        </Popover.Content>
      </Popover.Root>
      <Button
        size="icon"
        variant="ghost"
        aria-label={captureName}
        title={captureName}
        onClick={onCapture}
        disabled={plan || captureStatus === 'capturing'}
      >
        {captureStatus === 'capturing' ? (
          <Spinner aria-hidden />
        ) : captureStatus === 'done' ? (
          <Check className="size-3.5" />
        ) : (
          <Camera className="size-3.5" />
        )}
      </Button>
      <DirectorVideoExportMenu
        videoStatus={videoStatus}
        videoSupported={videoSupported}
        onExport={onExport}
      />
    </div>
  )
}
