import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/pages/canvas/director/components/dialog'

type DirectorCloseConfirmationProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onDiscard: () => void
  onSave: () => void
}

export function DirectorCloseConfirmation({
  open,
  onOpenChange,
  onDiscard,
  onSave,
}: DirectorCloseConfirmationProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="z-[180] max-w-[420px] p-5">
        <DialogTitle className="text-sm font-semibold">保存导演台修改？</DialogTitle>
        <DialogDescription className="mt-2 text-sm leading-6 text-contrast/55 light:text-muted-foreground">
          当前场景还有未保存修改。关闭后这些修改将不会写入画布项目。
        </DialogDescription>
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onDiscard}>
            放弃修改
          </Button>
          <Button type="button" onClick={onSave}>
            保存并关闭
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
