// Never transmit the exception, stack, location or user content. Raw fetch
// avoids opening session-expiry dialogs in response to failed telemetry.
let installed = false

export function observeBrowserErrors(app: 'web' | 'admin') {
  if (installed) return
  installed = true
  let next = 0
  const report = (event: Event) => {
    if (Date.now() < next) return
    next = Date.now() + 30_000
    void fetch('/api/v1/system/browser-errors', {
      method: 'POST',
      credentials: 'same-origin',
      referrer: '',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json', 'X-OpenGenCanvas-Request': '1' },
      body: JSON.stringify({ app, kind: event.type }),
      keepalive: true,
    }).catch(() => {})
  }
  window.addEventListener('error', report)
  window.addEventListener('unhandledrejection', report)
}
