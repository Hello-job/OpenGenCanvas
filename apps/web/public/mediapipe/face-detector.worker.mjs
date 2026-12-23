// Load the pinned MediaPipe modules as native worker assets, including on the first dev request.
import { FaceDetector } from './vision_bundle.mjs'

self.onmessage = async ({ data: image }) => {
  let detector
  try {
    detector = await FaceDetector.createFromOptions(
      {
        wasmLoaderPath: new URL('./wasm/vision_wasm_module_internal.js', import.meta.url).href,
        wasmBinaryPath: new URL('./wasm/vision_wasm_module_internal.wasm', import.meta.url).href,
      },
      {
        baseOptions: {
          modelAssetPath: new URL(
            '../canvas/models/blaze-face-full-range-sparse.tflite',
            import.meta.url,
          ).href,
        },
        runningMode: 'IMAGE',
        minDetectionConfidence: 0.25,
        minSuppressionThreshold: 0.3,
      },
    )
    self.postMessage(detector.detect(image))
  } catch {
    self.postMessage({ error: true })
  } finally {
    detector?.close()
    image.close()
  }
}
