import { cubeSize } from '../utils/color-grade'
import type { ClipColorAdjustment } from '../types'

// 3D 纹理的线性采样与 FFmpeg lut3d 的 trilinear 共用同一份色表。
const vertex = `#version 300 es
out vec2 uv;
void main() {
  vec2 p=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
  uv=vec2(p.x,1.-p.y);
  gl_Position=vec4(2.*p-1.,0.,1.);
}`
const fragment = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler2D source;
uniform sampler3D colors;
uniform vec3 textureAmount;
in vec2 uv;
out vec4 result;
void main() {
  vec4 pixel=texture(source,uv);
  vec3 rgb=pixel.rgb;
  if(textureAmount.x>0.){
    const float w[5]=float[5](1.,4.,6.,4.,1.);
    const vec3 luma=vec3(.2126,.7152,.0722);
    vec2 stepSize=1./vec2(textureSize(source,0));
    float blurred=0.;
    for(int y=0;y<5;++y)for(int x=0;x<5;++x)
      blurred+=dot(texture(source,uv+vec2(x-2,y-2)*stepSize).rgb,luma)*w[x]*w[y];
    rgb+=textureAmount.x*(dot(rgb,luma)-blurred/256.);
  }
  float size=float(textureSize(colors,0).x);
  rgb=texture(colors,(clamp(rgb,0.,1.)*(size-1.)+.5)/size).rgb;
  float falloff=pow(cos(length(uv-.5)*1.57079633*abs(textureAmount.y)),4.);
  rgb*=textureAmount.y>=0.?falloff:1./max(.01,falloff);
  float noise=fract(sin(dot(floor(gl_FragCoord.xy),vec2(12.9898,78.233)))*43758.5453);
  result=vec4(clamp(rgb+(noise-.5)*textureAmount.z*.25,0.,1.),pixel.a);
}`

export function createGradeRenderer() {
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: false })
  if (!gl?.createProgram) return null
  const program = gl.createProgram()
  if (!program) return null
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)
    if (!shader) return null
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    return null
  }
  gl.useProgram(program)
  gl.uniform1i(gl.getUniformLocation(program, 'colors'), 1)
  const amount = gl.getUniformLocation(program, 'textureAmount')
  const textures = [gl.TEXTURE_2D, gl.TEXTURE_3D].map((target, index) => {
    gl.activeTexture(gl.TEXTURE0 + index)
    const texture = gl.createTexture()
    gl.bindTexture(target, texture)
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return texture
  })
  let last: Float32Array | undefined
  return {
    draw(
      media: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
      width: number,
      height: number,
      color: ClipColorAdjustment,
      cube: Float32Array,
    ) {
      if (gl.isContextLost()) return
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
      gl.viewport(0, 0, width, height)
      if (last !== cube) {
        gl.activeTexture(gl.TEXTURE1)
        gl.texImage3D(
          gl.TEXTURE_3D,
          0,
          gl.RGB16F,
          cubeSize,
          cubeSize,
          cubeSize,
          0,
          gl.RGB,
          gl.FLOAT,
          cube,
        )
        last = cube
      }
      gl.activeTexture(gl.TEXTURE0)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, media)
      gl.uniform3f(
        amount,
        (color.sharpen ?? 0) / 100,
        (color.vignette ?? 0) / 100,
        (color.grain ?? 0) / 100,
      )
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      return canvas
    },
    dispose() {
      textures.forEach((texture) => gl.deleteTexture(texture))
      gl.deleteProgram(program)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}
