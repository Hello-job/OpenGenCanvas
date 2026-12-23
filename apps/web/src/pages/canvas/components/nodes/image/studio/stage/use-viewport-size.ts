/**
 * 图片编辑器 viewport 监听。
 * 监听窗口 resize，更新 viewport 尺寸。
 */
import { useEffect, useState } from 'react'

export const useImageEditorViewport = () => {
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 })

  useEffect(() => {
    const update = () => {
      setViewportSize({ width: window.innerWidth, height: window.innerHeight })
    }
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])

  return viewportSize
}
