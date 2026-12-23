import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { createCanvas, listCanvases } from '@/pages/canvas/services/canvases'

export function CanvasEntryPage() {
  const navigate = useNavigate(),
    id = useRef(crypto.randomUUID()),
    [error, setError] = useState('')
  useEffect(() => {
    let active = true
    void listCanvases()
      .then(async (result) => {
        if (!active) return
        const canvas = result.canvases[0] ?? (await createCanvas(id.current))
        if (active)
          await navigate({
            to: '/canvas/$canvasId',
            params: { canvasId: canvas.id },
            replace: true,
          })
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
    return () => {
      active = false
    }
  }, [navigate])
  return (
    <main className="grid h-dvh place-content-center gap-4 text-center text-sm text-soft">
      <p role="status">{error || '正在打开画布…'}</p>
      {error && <Link to="/workbench">返回工作台</Link>}
    </main>
  )
}
