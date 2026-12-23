/**
 * 图片编辑器导出下载。
 * 导出文件名、canvas blob、下载。
 */

export const getCanvasExportFileName = (type: 'png' | 'jpg' | 'psd', timestamp = Date.now()) => {
  return `canvas-${timestamp}.${type}`
}

export const canvasToBlob = (canvas: HTMLCanvasElement, mime: string, quality?: number) => {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality))
}
