import { MeshBasicMaterial } from 'three'

export function createPanoramaMaterial() {
  const material = new MeshBasicMaterial()
  material.onBeforeCompile = (shader) => {
    // 仅在经度接缝两侧各 1% 范围交叉采样；接点颜色一致，其余画面不变。
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
#ifdef USE_MAP
  vec4 panoramaColor = texture2D(map, vMapUv);
  float seamDistance = min(vMapUv.x, 1.0 - vMapUv.x);
  float seamWeight = 0.5 * (1.0 - smoothstep(0.0, 0.01, seamDistance));
  if (seamWeight > 0.0) {
    vec4 oppositeColor = texture2D(map, vec2(1.0 - vMapUv.x, vMapUv.y));
    panoramaColor = mix(panoramaColor, oppositeColor, seamWeight);
  }
  diffuseColor *= panoramaColor;
#endif
`,
    )
  }
  material.customProgramCacheKey = () => 'panorama-seam-blend-v1'
  return material
}
