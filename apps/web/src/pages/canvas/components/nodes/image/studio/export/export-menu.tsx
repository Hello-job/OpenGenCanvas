import { Download } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'

export function ImageEditorExportMenu({
  onExport,
}: {
  onExport: (format: 'png' | 'jpg' | 'psd') => void
}) {
  const { t } = useI18n()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          className="rounded-full"
          aria-label={t('canvas.imageEditor.export')}
        >
          <Download className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {(['png', 'jpg', 'psd'] as const).map((format) => (
          <DropdownMenuItem key={format} onSelect={() => onExport(format)}>
            {t('canvas.imageEditor.exportFormat', { format: format.toUpperCase() })}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
