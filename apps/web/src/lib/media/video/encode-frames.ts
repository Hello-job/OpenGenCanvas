type CanvasVideoOptions = {
  canvas: HTMLCanvasElement
  format: 'mp4' | 'webm'
  fragmentedMp4?: boolean
  duration: number
  fps: number
  signal: AbortSignal
  drawFrame: (time: number) => void | Promise<void>
  onProgress?: (value: number) => void
}

export async function encodeCanvasFrames({
  canvas,
  format,
  fragmentedMp4 = false,
  duration,
  fps,
  signal,
  drawFrame,
  onProgress,
}: CanvasVideoOptions): Promise<Blob> {
  if (typeof VideoEncoder === 'undefined') throw new Error('当前浏览器不支持逐帧视频编码')
  const {
    Output,
    StreamTarget,
    CanvasSource,
    Mp4OutputFormat,
    WebMOutputFormat,
    getFirstEncodableVideoCodec,
    QUALITY_HIGH,
  } = await import('mediabunny')
  const codec = await getFirstEncodableVideoCodec(format === 'mp4' ? ['avc'] : ['vp9', 'av1'], {
    width: canvas.width,
    height: canvas.height,
    frameRate: fps,
    bitrate: QUALITY_HIGH,
  })
  if (!codec) throw new Error('当前浏览器无法编码所选视频格式、分辨率或帧率')
  const blocks: Uint8Array<ArrayBuffer>[] = [],
    blockSize = 1024 * 1024
  let byteLength = 0
  const target = new StreamTarget(
    new WritableStream({
      write({ data, position }) {
        if (position < 0 || position + data.length > 256 * 1024 * 1024)
          throw new Error('视频超过 256 MiB，请缩短时长')
        byteLength = Math.max(byteLength, position + data.length)
        let offset = 0
        while (offset < data.length) {
          const block = Math.floor((position + offset) / blockSize),
            local = (position + offset) % blockSize,
            size = Math.min(data.length - offset, blockSize - local)
          blocks[block] ??= new Uint8Array(blockSize)
          blocks[block].set(data.subarray(offset, offset + size), local)
          offset += size
        }
      },
    }),
    { chunked: true, chunkSize: blockSize },
  )
  const output = new Output({
    target,
    format:
      format === 'mp4'
        ? new Mp4OutputFormat({ fastStart: fragmentedMp4 ? 'fragmented' : false })
        : new WebMOutputFormat(),
  })
  const source = new CanvasSource(canvas, { codec, bitrate: QUALITY_HIGH, keyFrameInterval: 2 })
  const samples = duration * fps
  const endsOnFrame = Math.abs(samples - Math.round(samples)) < 1e-9
  // A declared CFR snaps durations, including a deliberately shortened final frame.
  output.addVideoTrack(source, endsOnFrame ? { frameRate: fps } : {})

  try {
    signal.throwIfAborted()
    await output.start()
    const frameCount = endsOnFrame ? Math.round(samples) : Math.ceil(samples)
    for (let i = 0; i < frameCount; i++) {
      signal.throwIfAborted()
      const time = i / fps
      await drawFrame(time)
      signal.throwIfAborted()
      await source.add(time, Math.min(1 / fps, duration - time))
      onProgress?.((i + 1) / frameCount)
    }
    signal.throwIfAborted()
    source.close()
    await output.finalize()
    if (!byteLength) throw new Error('视频导出没有产生文件')
    const parts = blocks.map((block, index) =>
      index === blocks.length - 1 ? block.subarray(0, byteLength - index * blockSize) : block,
    )
    return new Blob(parts, { type: format === 'mp4' ? 'video/mp4' : 'video/webm' })
  } catch (error) {
    if (output.state !== 'finalized' && output.state !== 'canceled') await output.cancel()
    throw error
  }
}
