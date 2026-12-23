import { useLayoutEffect, type RefObject } from 'react'
import { useReactFlow } from '@xyflow/react'
import { imageWorkspaceViewport } from '@/pages/canvas/editor/image/workspace-layout'

// Focus node, persistent top tools and bottom workspace as a single editor on open.
// Resize reflows the editor; normal pan/zoom stays under the user's control.
export function useImageWorkspaceFit(nodeId: string, panelRef: RefObject<HTMLElement | null>) {
  const flow = useReactFlow()
  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    const toolbar = document.querySelector<HTMLElement>(
      `[data-image-toolbar-node="${CSS.escape(nodeId)}"]`,
    )
    let frame = 0
    const fit = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const node = flow.getInternalNode(nodeId)
        if (!node) return
        const next = imageWorkspaceViewport({
          node: {
            ...node.internals.positionAbsolute,
            width: node.measured.width ?? node.width ?? 480,
            height: node.measured.height ?? node.height ?? 270,
          },
          panelHeight: panel.getBoundingClientRect().height,
          panelWidth: panel.getBoundingClientRect().width,
          toolbarHeight: toolbar?.getBoundingClientRect().height ?? 36,
          toolbarWidth: toolbar?.getBoundingClientRect().width ?? 0,
          navigation: document
            .querySelector<HTMLInputElement>('input[aria-label="画布名称"]')
            ?.parentElement?.getBoundingClientRect(),
          viewport: { width: window.innerWidth, height: window.innerHeight },
        })
        void flow.setViewport(next, {
          duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180,
        })
      })
    }
    const observer = new ResizeObserver(fit)
    observer.observe(panel)
    if (toolbar) observer.observe(toolbar)
    window.addEventListener('resize', fit)
    fit()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', fit)
      cancelAnimationFrame(frame)
    }
  }, [flow, nodeId, panelRef])
}
