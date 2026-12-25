import type { ClipTransition } from '../types'

// 统一用左上角原点。方向向量表示新画面推进方向，平移时画面跟着同向移动。
const mode = {
  blend: 0,
  flash: 1,
  zoom: 2,
  wipe: 3,
  slide: 4,
  curtain: 5,
  circle: 6,
  iris: 7,
  wind: 8,
}
const effects: Record<ClipTransition['kind'], [number, number, number]> = {
  dissolve: [mode.blend, 0, 0],
  black: [mode.flash, 0, 0],
  white: [mode.flash, 1, 0],
  zoomin: [mode.zoom, 0, 0],
  wipeleft: [mode.wipe, -1, 0],
  wiperight: [mode.wipe, 1, 0],
  wipeup: [mode.wipe, 0, -1],
  wipedown: [mode.wipe, 0, 1],
  slideleft: [mode.slide, -1, 0],
  slideright: [mode.slide, 1, 0],
  slideup: [mode.slide, 0, -1],
  slidedown: [mode.slide, 0, 1],
  vertopen: [mode.curtain, 1, 0],
  horzopen: [mode.curtain, 0, 1],
  circleopen: [mode.circle, 1, 0],
  circleclose: [mode.circle, -1, 0],
  circlecrop: [mode.iris, 1, 0],
  rectcrop: [mode.iris, 0, 0],
  windleft: [mode.wind, -1, 0],
  windright: [mode.wind, 1, 0],
  windup: [mode.wind, 0, -1],
  winddown: [mode.wind, 0, 1],
}

const vertex = `
attribute vec2 position;
varying vec2 point;
void main() {
  point = vec2(.5) + position * vec2(.5, -.5);
  gl_Position = vec4(position, 0., 1.);
}`

const fragment = `
precision highp float;
varying vec2 point;
uniform sampler2D beforeFrame, afterFrame;
uniform vec2 resolution, axis;
uniform int effect;
uniform float phase;

void main() {
  vec2 centered = 2. * point - 1.;
  vec2 source = point;
  vec2 target = point;
  float amount = phase;
  float across = .5 + .5 * dot(centered, axis);
  float radius = length(resolution * centered) / length(resolution);

  if (effect == ${mode.slide}) {
    source -= phase * axis;
    target = source + axis;
    amount = 1. - step(phase, across);
  } else if (effect == ${mode.wipe}) {
    amount = 1. - step(phase, across);
  } else if (effect == ${mode.zoom}) {
    source = mix(point, vec2(.5), smoothstep(0., .5, phase));
    amount = smoothstep(.5, 1., phase);
  } else if (effect == ${mode.curtain}) {
    amount = smoothstep(0., 1., 2. * phase - abs(dot(centered, axis)));
  } else if (effect == ${mode.circle}) {
    float edge = smoothstep(0., 1., radius + axis.x * (1.5 - 3. * phase));
    amount = axis.x > 0. ? 1. - edge : edge;
  } else if (effect == ${mode.iris}) {
    float opening = abs(1. - 2. * phase);
    bool inside = axis.x > 0. ? radius < opening * opening * opening
                              : max(abs(centered.x), abs(centered.y)) < opening;
    if (!inside) {
      gl_FragColor = vec4(0., 0., 0., 1.);
      return;
    }
    amount = step(.5, phase);
  } else if (effect == ${mode.wind}) {
    float row = floor(axis.x == 0. ? gl_FragCoord.x : gl_FragCoord.y);
    float scatter = fract(43758.5453 * sin(12.9898 * row));
    amount = smoothstep(0., 1., 6. * phase - 4. * across - scatter);
  }
  vec4 a = texture2D(beforeFrame, source);
  vec4 b = texture2D(afterFrame, target);
  if (effect == ${mode.flash}) {
    vec3 tint = vec3(axis.x);
    a.rgb = mix(a.rgb, tint * a.a, smoothstep(0., .2, phase));
    b.rgb = mix(tint * b.a, b.rgb, smoothstep(0., .8, phase));
  }
  gl_FragColor = mix(a, b, amount);
}`

export function createWebGLTransition(canvas: HTMLCanvasElement) {
  if (typeof WebGLRenderingContext === 'undefined') return null
  const gl = canvas.getContext('webgl', { antialias: false, depth: false })
  if (!gl) return null
  const program = gl.createProgram()
  if (!program) return null
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)
    if (!shader) {
      gl.deleteProgram(program)
      return null
    }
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
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const position = gl.getAttribLocation(program, 'position')
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
  gl.enableVertexAttribArray(position)
  const uniform = (name: string) => gl.getUniformLocation(program, name)
  const resolution = uniform('resolution')
  const phase = uniform('phase')
  const effect = uniform('effect')
  const axis = uniform('axis')
  const textures = ['beforeFrame', 'afterFrame'].map((name, index) => {
    const texture = gl.createTexture()
    gl.uniform1i(uniform(name), index)
    gl.activeTexture(gl.TEXTURE0 + index)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return texture
  })
  return {
    draw(
      context: CanvasRenderingContext2D,
      incoming: HTMLCanvasElement,
      kind: ClipTransition['kind'],
      progress: number,
    ) {
      if (gl.isContextLost()) return false
      const { width, height } = incoming
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
      gl.viewport(0, 0, width, height)
      gl.uniform2f(resolution, width, height)
      gl.uniform1f(phase, progress)
      const [operation, x, y] = effects[kind]
      gl.uniform1i(effect, operation)
      gl.uniform2f(axis, x, y)
      for (const [index, frame] of [context.canvas, incoming].entries()) {
        gl.activeTexture(gl.TEXTURE0 + index)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame)
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      context.save()
      context.globalCompositeOperation = 'copy'
      context.drawImage(canvas, 0, 0)
      context.restore()
      return true
    },
    dispose() {
      textures.forEach((texture) => gl.deleteTexture(texture))
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}
