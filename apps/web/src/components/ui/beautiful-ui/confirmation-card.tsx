// Adapted from Beautiful UI RecommendationCard's content/footer shell (MIT, 2026).
// Real operation details and callbacks replace the demo confidence meter and acceptance state.
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'

export function ConfirmationCard({
  title,
  description,
  items,
  warning,
  disabled,
  busy,
  onApprove,
  onReject,
}: {
  title: string
  description: string
  items: string[]
  warning?: string
  disabled: boolean
  busy: boolean
  onApprove: () => void
  onReject: () => void
}) {
  return (
    <section
      className="beautiful-agent w-full min-w-0 overflow-hidden rounded-[var(--radius-content)] border border-border bg-field"
      aria-label={title}
      aria-busy={busy}
    >
      <div className="p-3.5">
        <h3 className="text-sm font-medium">{title}</h3>
        <p className="mt-1.5 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap text-soft">
          {description}
        </p>
        {!!items.length && (
          <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto overscroll-contain text-sm text-soft">
            {items.map((item, index) => (
              <li key={`${index}:${item}`} className="wrap-anywhere whitespace-pre-wrap">
                {item}
              </li>
            ))}
          </ul>
        )}
        {warning && <p className="mt-3 text-sm text-warning">{warning}</p>}
      </div>
      <div className="flex items-center justify-end gap-2 border-t border-line px-3 py-2">
        <Button variant="ghost" size="sm" disabled={disabled} onClick={onReject}>
          暂不执行
        </Button>
        <Button variant="primary" size="sm" disabled={disabled} onClick={onApprove}>
          {busy ? '提交中…' : '审阅并执行'}
        </Button>
      </div>
    </section>
  )
}
