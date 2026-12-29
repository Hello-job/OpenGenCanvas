import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { ArrowUp } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
export function ImageToolGenerateButton({
  loading,
  disabled = false,
  onClick,
  className,
}: {
  loading: boolean
  disabled?: boolean
  onClick: () => void
  className?: string
}) {
  return (
    <IconButton
      variant="brand"
      aria-label="生成"
      disabled={loading || disabled}
      onClick={onClick}
      className={className}
    >
      {loading ? <Spinner aria-hidden /> : <ArrowUp className="size-3.5" />}
    </IconButton>
  )
}
