export function downloadEditedVideo(
  blob: Blob,
  name: string,
  format: 'mp4' | 'mov' | 'webm' | 'zip' | 'xml' = 'mp4',
) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${name}.${format}`
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
