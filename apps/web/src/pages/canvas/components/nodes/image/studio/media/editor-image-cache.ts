export class EditorImageCache {
  private readonly images = new Map<string, HTMLImageElement>()
  private readonly pending = new Map<string, Promise<HTMLImageElement>>()
  private readonly listeners = new Set<(url: string) => void>()

  get(url: string) {
    return this.images.get(url)
  }

  load = (url: string): Promise<HTMLImageElement> => {
    const image = this.get(url)
    if (image) return Promise.resolve(image)
    const pending = this.pending.get(url)
    if (pending) return pending

    const img = new Image()
    img.crossOrigin = 'anonymous'
    const request = new Promise<HTMLImageElement>((resolve, reject) => {
      img.onload = () => {
        this.pending.delete(url)
        this.images.set(url, img)
        resolve(img)
        for (const listener of this.listeners) listener(url)
      }
      img.onerror = (error) => {
        this.pending.delete(url)
        reject(error)
      }
    })
    this.pending.set(url, request)
    img.src = url
    return request
  }

  onLoad(listener: (url: string) => void) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}
