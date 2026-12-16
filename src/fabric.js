// A deformable membrane. XY stores in-plane extension, Z the transverse wave.
// Vertex depth and the two tangents are computed from the same spring lattice.
export const vertex = `#version 300 es
uniform float uAspect,uZoom;
uniform vec2 uFocus;
layout(location=0) in vec3 delta;
layout(location=1) in vec3 slope;
layout(location=2) in vec2 coord;
out vec2 uv;
out vec3 gradient;
out float depth;
void main(){
  vec2 pos=(coord-.5)+delta.xy/vec2(uAspect,1.);
  float scale=1.+delta.z*.32;
  gl_Position=vec4((pos*uZoom*scale+(.5-uFocus)*(uZoom-1.))*vec2(2.,-2.),-delta.z,1.);
  uv=coord;
  gradient=slope;
  depth=delta.z;
}`

export function surface(kind) {
  return `
#define KIND ${kind}
uniform sampler2D base,marks;
in vec2 uv;
in vec3 gradient;
in float depth;
float noise21(vec2 a){
 vec3 p=fract(vec3(a.xyx)*vec3(.1031,.1030,.0973));
 p+=dot(p,p.yzx+33.33);
 return fract((p.x+p.y)*p.z);
}
vec3 material(vec2 p){
 vec2 size=vec2(uAspect,1.);
 vec2 tex=(uv-.5)*size/(max(uAspect/1.77778,1.)*vec2(1.77778,1.))+.5;
 vec3 c=texture(base,tex).rgb;
 vec2 g=gradient.xy;
 float z=gradient.z;
 float magnify=smoothstep(1.25,4.5,uZoom);
 float speck=noise21(floor(tex*vec2(6200.,3500.)))-.5;
 #if KIND == 0
 // Crossed warp and weft; soften near the pixel limit.
 vec2 yarn=tex*vec2(2350.,1322.);
 vec2 thread=sin(6.2832*(yarn+.075*sin(yarn.yx*3.14)));
 c*=vec3(1.025,.87,.95)*(1.+magnify*(.13*thread.x+.09*thread.y+.24*speck));
 vec3 n=normalize(vec3(g,1.));
 float shade=dot(n.xy,vec2(.68,.5));
 float glint=exp(-22.*pow(abs(n.x*.6+n.y+.5),2.));
 c*=clamp(1.+shade*.85+depth*2.6-z*.23,.35,1.68);
 c+=vec3(1.,.46,.42)*glint*(.08+.24*c.r)*smoothstep(.0,.32,length(g));
 float env=.5+.5*sin(8.*c.r+5.*n.x+4.*n.y);
 c=mix(c,vec3(.94,.95,1.)*(.09+.43*c.r+.45*pow(env,3.)+.22*glint),uMix*.94);
 #elif KIND == 1
 // The nap field stores direction and compression. Sample along the individual fibre.
 vec3 m=texture(marks,uv).rgb;
 vec2 comb=(m.xy*255.-128.)/127.;
 vec2 v=normalize(vec2(.24,-.7)+comb*1.55);
 vec2 f=(uv-.5)*size*1150.;
 float fuzz=noise21(floor(vec2(dot(f,v)*.19,dot(f,vec2(-v.y,v.x)))));
 float brushing=dot(comb,vec2(-.46,-.83));
 float light=dot(g,vec2(.53,.85));
 c*=clamp(1.+brushing*.87+light*.7-m.b*.22+(.17+.48*magnify)*(fuzz-.5),.24,1.85);
 c+=vec3(.19,.86,.76)*m.b*(.24+.22*brushing)*(.7+fuzz);
 c+=vec3(.75,.96,1.)*uMix*smoothstep(.06,.67,length(g))*(.23+fuzz*.55);
 #else
 // Plastically set creases bend the reflection long after the finger leaves.
 vec2 d=1./vec2(textureSize(marks,0));
 vec3 m=texture(marks,uv).rgb;
 vec2 e=vec2(texture(marks,uv+vec2(d.x,0.)).r-texture(marks,uv-vec2(d.x,0.)).r,
             texture(marks,uv+vec2(0.,d.y)).r-texture(marks,uv-vec2(0.,d.y)).r);
 vec2 slope=g+e*3.;
 float a=dot(slope,vec2(.55,.84));
 float t=textureLod(base,tex,2.1).g+.21*a;
 float spec=smoothstep(.56,.99,cos(8.*t+1.9*slope.x));
 float mask=clamp(m.b+length(slope),0.,1.);
 vec3 r=vec3(1.,.69,.25)*(.23+.43*sin(t*6.)+.52*c.r)+vec3(1.,.89,.64)*spec*.84;
 c=mix(c,r,.63*mask);
 c=mix(c,vec3(1.,.74,.36)*(.48+.43*cos(7.*t+2.*a)+.42*t)+vec3(.54,.49,.31)*spec,.67*uMix);
 c*=1.+magnify*speck*.19;
 #endif
 return c;
}`
}

// Fixed-size surface memory, independent of device resolution.
function memory(name, foil) {
  const w = 512,
    h = 320,
    key = 'tactile-v1-' + name
  const pixels = new Uint8Array(w * h * 4)
  let dirty = true,
    changed = false
  function reset() {
    for (let i = 0; i < pixels.length; i += 4) {
      pixels[i] = pixels[i + 1] = 128
      pixels[i + 2] = 0
      pixels[i + 3] = 255
    }
    dirty = changed = true
  }
  reset()
  try {
    const saved = localStorage.getItem(key)
    if (saved) {
      const data = atob(saved)
      if (data.length === pixels.length)
        for (let i = 0; i < data.length; i++) pixels[i] = data.charCodeAt(i)
    }
  } catch {}
  changed = false
  function brush({ x, y, dx, dy, pressure, age }, aspect, mix, dt) {
    const speed = Math.hypot(dx, dy),
      steps = Math.min(55, 1 + Math.floor(speed / 0.012))
    const vx = dx / (speed || 1),
      vy = dy / (speed || 1)
    const radius = (foil ? 0.106 : 0.066) * (0.74 + pressure * 0.46 + Math.min(age, 0.6) * 0.19)
    const strength = Math.min(1, dt * 10 + (speed / steps) * 46 + (age < 0.035 ? 0.36 : 0))
    for (let j = 1; j <= steps; j++) {
      const cx = ((x - dx * (1 - j / steps)) * w) / aspect,
        cy = (y - dy * (1 - j / steps)) * h
      const rx = (radius * w) / aspect,
        ry = radius * h
      for (let b = Math.max(0, Math.floor(cy - ry)); b < Math.min(h, cy + ry); b++)
        for (let a = Math.max(0, Math.floor(cx - rx)); a < Math.min(w, cx + rx); a++) {
          const u = (a - cx) / rx,
            v = (b - cy) / ry,
            r = u * u + v * v
          if (r >= 1) continue
          const i = 4 * (a + b * w),
            weight = (1 - r) * (1 - r) * strength
          if (foil) {
            const fold = Math.abs(
              Math.sin(4 * Math.atan2(v, u) + r * 2 + 1.2 * Math.sin(a * 0.11 + b * 0.06)),
            )
            const goal = 128 + (1 - mix) * (195 * fold - 116 - 68 * Math.exp(-18 * r))
            pixels[i] = Math.max(0, Math.min(255, Math.round(pixels[i] + (goal - pixels[i]) * weight)))
          } else {
            const pull = mix * 0.96,
              s = speed < 0.0002 ? 0.14 : 1
            pixels[i] = Math.round(
              pixels[i] + (128 + 118 * (vx * (1 - pull) - u * pull) - pixels[i]) * weight * s,
            )
            pixels[i + 1] = Math.round(
              pixels[i + 1] + (128 + 118 * (vy * (1 - pull) - v * pull) - pixels[i + 1]) * weight * s,
            )
          }
          pixels[i + 2] = Math.round(
            pixels[i + 2] + (255 * (foil ? 1 - mix : 1) - pixels[i + 2]) * weight,
          )
        }
    }
    dirty = changed = true
  }
  return {
    reset,
    brush,
    upload(gl) {
      if (!dirty) return
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      dirty = false
    },
    save() {
      if (!changed) return
      try {
        let str = ''
        for (let i = 0; i < pixels.length; i += 8192)
          str += String.fromCharCode(...pixels.subarray(i, i + 8192))
        localStorage.setItem(key, btoa(str))
        changed = false
      } catch {}
    },
  }
}

export function fabric(gl, program, kind, img) {
  const silk = kind === 0,
    foil = kind === 2
  const marks = silk ? null : memory(foil ? 'foil' : 'velvet', foil)
  const textures = [],
    buffers = []
  function texture(unit, name, image) {
    const tex = gl.createTexture()
    textures.push(tex)
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    for (let k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, image ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
    if (image) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
      gl.generateMipmap(gl.TEXTURE_2D)
    }
    gl.uniform1i(gl.getUniformLocation(program, name), unit)
  }
  texture(0, 'base', img)
  if (marks) texture(1, 'marks')
  const W = 105,
    H = 75,
    N = W * H,
    row = W * 3
  const offset = new Float32Array(3 * N),
    vel = offset.slice(),
    slope = offset.slice()
  const uv = new Float32Array(N * 2),
    indices = []
  for (let i = 0; i < N; i++) {
    const x = i % W,
      y = (i / W) | 0
    uv[2 * i] = x / (W - 1)
    uv[2 * i + 1] = y / (H - 1)
    if (x && y) indices.push(i - W - 1, i - W, i, i, i - 1, i - W - 1)
  }
  function attr(loc, n, data) {
    const b = gl.createBuffer()
    buffers.push(b)
    gl.bindBuffer(gl.ARRAY_BUFFER, b)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW)
    gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 0, 0)
    gl.enableVertexAttribArray(loc)
  }
  attr(0, 3, offset)
  attr(1, 3, slope)
  attr(2, 2, uv)
  const idx = gl.createBuffer()
  buffers.push(idx)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW)
  const held = new Map()
  function update(frame) {
    const { points, aspect, dt, mix } = frame
    const dx = (W - 1) / aspect,
      dy = H - 1
    for (let id of held.keys()) if (!points.some((p) => p.id === id)) held.delete(id)
    for (const p of points) {
      marks?.brush(p, aspect, mix, dt)
      let h = held.get(p.id)
      if (!h) held.set(p.id, (h = { x: p.x - p.dx, y: p.y - p.dy }))
      let distance = Math.hypot(p.x - h.x, p.y - h.y),
        limit = silk ? 0.17 : 0.045
      if (distance > limit) {
        h.x = p.x + ((h.x - p.x) * limit) / distance
        h.y = p.y + ((h.y - p.y) * limit) / distance
      }
    }
    marks?.upload(gl)
    // Symplectic Euler with a CFL bound. The edge nodes stay pinned.
    const steps = Math.ceil(dt * 200),
      t = dt / steps
    const stiffness = silk ? 62 + mix * 34 : foil ? 49 + mix * 37 : 48
    const kx = (stiffness * Math.min(1, dx / dy)) ** 2,
      ky = stiffness ** 2
    const drag = Math.exp(-t * (silk ? 6.5 - mix * 3 : foil ? 18 - mix * 14 : 22))
    const restore = silk ? 42 : foil ? 230 - 170 * mix : 230
    for (let s = 0; s < steps; s++) {
      for (let b = 1; b < H - 1; b++)
        for (let i = b * row + 3, end = (b + 1) * row - 3; i < end; i++) {
          const d = offset[i]
          vel[i] =
            drag *
            (vel[i] +
              t *
                ((offset[i + 3] + offset[i - 3] - 2 * d) * kx +
                  (offset[i + row] + offset[i - row] - 2 * d) * ky -
                  restore * d))
        }
      for (const p of points) {
        const h = held.get(p.id),
          tx = p.x - h.x,
          ty = p.y - h.y
        const r = silk ? 0.36 : foil ? 0.14 + 0.15 * mix : 0.14,
          force = (silk ? 480 : 1070) * t
        for (let b = Math.max(1, Math.floor((h.y - r) * dy)); b < Math.min(H - 1, (h.y + r) * dy); b++)
          for (
            let a = Math.max(1, Math.floor((h.x - r) * dx));
            a < Math.min(W - 1, (h.x + r) * dx);
            a++
          ) {
            const x = a / dx - h.x,
              y = b / dy - h.y,
              i = (a + b * W) * 3
            const d = (x * x + y * y) / (r * r)
            if (d > 1) continue
            const w = (1 - d) ** 3 * force
            const ridge = silk
              ? Math.sin((x * ty - y * tx) * 310 + (x + y) * 24) *
                Math.min(0.065, Math.hypot(tx, ty) * 0.48)
              : 0
            const z = silk ? 0.125 + ridge : foil ? -0.071 - 0.11 * mix : mix * 0.136 - 0.057
            vel[i] += w * (tx - offset[i])
            vel[i + 1] += w * (ty - offset[i + 1])
            vel[i + 2] +=
              w * (z * (0.7 + p.pressure * 0.52) * Math.exp(-d * (silk ? 2 : 4)) - offset[i + 2])
          }
      }
      for (let i = row; i < offset.length - row; i++)
        offset[i] = Math.max(-0.28, Math.min(0.28, offset[i] + vel[i] * t))
    }
    let strain = 0
    for (let i = row + 3; i < offset.length - row - 3; i += 3) {
      slope[i] = (offset[i + 5] - offset[i - 1]) * dx * 0.5
      slope[i + 1] = (offset[i + row + 2] - offset[i - row + 2]) * dy * 0.5
      slope[i + 2] =
        ((offset[i + 3] - offset[i - 3]) * dx + (offset[i + 1 + row] - offset[i + 1 - row]) * dy) * 0.5
      strain = Math.max(strain, Math.abs(slope[i + 2]))
    }
    frame.strain = Math.min(1, strain)
    for (let i = 0; i < 2; i++) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers[i])
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, i ? slope : offset)
    }
  }
  return {
    update,
    draw() {
      gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0)
    },
    reset() {
      marks?.reset()
      held.clear()
      offset.fill(0)
      vel.fill(0)
    },
    save() {
      marks?.save()
    },
    dispose() {
      buffers.forEach((b) => gl.deleteBuffer(b))
      textures.forEach((t) => gl.deleteTexture(t))
    },
  }
}
