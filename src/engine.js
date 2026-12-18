import { fabric, vertex, surface } from './fabric.js'
import * as mercury from './mercury.js'
import * as ice from './ice.js'
import * as sand from './sand.js'

export const names = [
  'silk',
  'mercury',
  'velvet',
  'ice',
  'gold',
  'sand',
  'jelly',
  'ink',
  'paper',
  'film',
  'clay',
  'ferro',
]
const studies = [0, mercury, 1, ice, 2, sand]
export const hasTexture = (index) => typeof studies[index] === 'number'
// Secondary studies are loaded on demand so entering Silk needs no additional downloads.
export async function prepare(index) {
  if (studies[index] == null) studies[index] = await import('./' + names[index] + '.js')
}
const plane = `#version 300 es
void main(){gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);}`
const header = `#version 300 es
precision highp float;
precision highp int;
uniform float uTime,uAspect,uZoom,uMix;
uniform vec2 uRes,uFocus;
out vec4 frag;
vec3 material(vec2 p);
void main(){
 vec2 q=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uRes.y;
 vec2 anchor=uFocus*vec2(uAspect,1.);
 vec2 p=(q-anchor)/uZoom+anchor;
 frag=vec4(material(p),1.);
}
`
export async function loadImage(index) {
  const img = new Image()
  img.src = 'assets/' + names[index] + '.webp'
  await img.decode()
  return img
}
export function mount(gl, index, img) {
  const mod = studies[index],
    mesh = typeof mod === 'number'
  const program = gl.createProgram()
  const vao = gl.createVertexArray()
  gl.bindVertexArray(vao)
  function compile(type, code) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, code)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
    return shader
  }
  const vert = compile(gl.VERTEX_SHADER, mesh ? vertex : mod.vertex || plane)
  const frag = compile(gl.FRAGMENT_SHADER, header + (mesh ? surface(mod) : mod.shader))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const msg = [
      gl.getProgramInfoLog(program),
      gl.getShaderInfoLog(vert),
      gl.getShaderInfoLog(frag),
    ].join(' ')
    gl.deleteProgram(program)
    gl.deleteVertexArray(vao)
    throw Error(msg)
  }
  gl.useProgram(program)
  const [time, aspect, zoom, mix, res, focus] = ['Time', 'Aspect', 'Zoom', 'Mix', 'Res', 'Focus'].map(
    (x) => gl.getUniformLocation(program, 'u' + x),
  )
  const simulation = mesh ? fabric(gl, program, mod, img) : mod.create(gl, program)
  return {
    draw(frame) {
      let w = gl.drawingBufferWidth,
        h = gl.drawingBufferHeight
      gl.viewport(0, 0, w, h)
      gl.uniform1f(time, frame.time)
      gl.uniform1f(aspect, frame.aspect)
      gl.uniform1f(zoom, frame.zoom)
      gl.uniform1f(mix, frame.mix)
      gl.uniform2f(res, w, h)
      gl.uniform2f(focus, frame.focusX ?? 0.5, frame.focusY ?? 0.5)
      simulation.update(frame)
      if (simulation.draw) {
        gl.enable(gl.DEPTH_TEST)
        gl.clear(gl.DEPTH_BUFFER_BIT)
        simulation.draw()
        gl.disable(gl.DEPTH_TEST)
      } else gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    reset() {
      simulation.reset()
    },
    save() {
      simulation.save?.()
    },
    dispose() {
      simulation.dispose()
      gl.bindVertexArray(null)
      gl.deleteVertexArray(vao)
      gl.useProgram(null)
      gl.deleteProgram(program)
    },
  }
}

// A small contact lens on the original still in browsers without WebGL2.
export function fallback(canvas, img) {
  const ctx = canvas.getContext('2d')
  return {
    draw({ aspect, zoom, points, focusX, focusY }) {
      const { width: w, height: h } = canvas
      const scale = Math.max(w / img.width, h / img.height) * zoom
      function base(s) {
        const a = img.width * s,
          b = img.height * s
        ctx.drawImage(
          img,
          (w - a) / 2 + (0.5 - focusX) * w * (zoom - 1),
          (h - b) / 2 + (0.5 - focusY) * h * (zoom - 1),
          a,
          b,
        )
      }
      base(scale)
      for (let p of points) {
        const x = w * focusX + (p.x - aspect * focusX) * h * zoom,
          y = h * focusY + (p.y - focusY) * h * zoom,
          r = h * 0.1
        ctx.save()
        ctx.beginPath()
        ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.clip()
        ctx.translate(-x * 0.25, -y * 0.25)
        ctx.scale(1.25, 1.25)
        base(scale)
        ctx.restore()
      }
    },
    reset() {},
    save() {},
    dispose() {},
  }
}
