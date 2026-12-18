// Wheel-thrown terracotta. Each cell carries height and the coordinates of
// the finger pad which last pressed it. Only affected rectangles travel to GL.
const H = 288,
  W = H * 3,
  N = H * W
const key = 'tactile.clay.1'
const { min, max, sin, cos, exp, abs, floor, ceil, sqrt } = Math
const clamp = (x, a, b) => max(a, min(b, x))

function wheel(x, y) {
  const u = x - 0.097 + 0.14 * (y - 0.48),
    v = (y - 0.475) * 1.26 + 0.05 * x
  const a = Math.atan2(v, u)
  let r = Math.hypot(u, v)
  r += 0.018 * sin(7 * x + 3 * y) + 0.005 * cos(14 * y + 7 * x) + 0.002 * sin(23 * x + 13 * y)
  // A gradual groove winds outward. Integer multiples of the angle keep
  // the surface continuous across the polar seam.
  const t =
    31 * r + a + 0.47 * sin(14 * r - 2 * a) + 0.19 * cos(4 * a + 12 * r) + 0.27 * sin(7 * x + 11 * y)
  const rim = sin(t) + 0.29 * cos(2 * t + 0.6) + 0.09 * sin(3 * t + 0.38)
  const bowl =
    -0.091 * exp(-27 * r * r) + 0.025 * cos(10 * r + 0.24 * cos(2 * a) * (1 - exp(-88 * r * r)))
  const tools =
    0.0021 * sin(113 * r + 2 * a) + 0.0012 * cos(176 * r + 5 * a) + 0.00053 * sin(280 * r + 5 * a)
  return H * (bowl + (1 - exp(-150 * r * r)) * (tools + rim * (0.016 + 0.005 * cos(7 * x - 11 * y))))
}

export function create(gl, program) {
  const tex = gl.createTexture(),
    dust = gl.createTexture()
  const state = new Float32Array(4 * N),
    base = new Float32Array(N),
    delta = new Float32Array(N)
  for (let i = 0; i < N; i++) {
    base[i] = wheel(((i % W) + 0.5) / H - 1.5, (floor(i / W) + 0.5) / H)
    state[i * 4] = base[i]
  }
  let changed = false
  // Two compact code units per touched sample and runs of untouched cells.
  try {
    const raw = localStorage.getItem(key)
    if (raw) {
      for (let k = 0, i = 0; k < raw.length && i < N; ) {
        const value = raw.charCodeAt(k++)
        if (value < 16384) {
          i += value
          continue
        }
        const uv = raw.charCodeAt(k++) - 32
        if (!Number.isFinite(uv)) break
        const j = i * 4
        state[j] += ((value % 1024) - 512) / 16
        state[j + 1] = ((uv % 192) - 96) / 80
        state[j + 2] = (floor(uv / 192) - 96) / 80
        state[j + 3] = (floor(value / 1024) - 16) / 31
        i++
      }
    }
  } catch {}
  function save() {
    if (!changed) return
    let raw = '',
      run = 0
    for (let i = 0; i < N; i++) {
      const j = i * 4
      const h = clamp(Math.round((state[j] - base[i]) * 16) + 512, 0, 1023)
      const w = Math.round(state[j + 3] * 31)
      if (h === 512 && !w) {
        if (++run === 16383) {
          raw += String.fromCharCode(run)
          run = 0
        }
        continue
      }
      if (run) {
        raw += String.fromCharCode(run)
        run = 0
      }
      const x = clamp(Math.round(state[j + 1] * 80) + 96, 0, 191)
      const y = clamp(Math.round(state[j + 2] * 80) + 96, 0, 191)
      raw += String.fromCharCode(16384 + w * 1024 + h, 32 + x + 192 * y)
    }
    try {
      localStorage.setItem(key, raw)
      changed = false
    } catch {}
  }
  function bind(unit, handle, name, wrap) {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, handle)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap)
    gl.uniform1i(gl.getUniformLocation(program, name), unit)
  }
  bind(1, tex, 'clay', gl.CLAMP_TO_EDGE)
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, W, H)
  const noise = new Uint8Array(256 * 256 * 4)
  let seed = 5791
  for (let i = 0; i < noise.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    noise[i] = seed >>> 24
  }
  bind(2, dust, 'dust', gl.REPEAT)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, noise)
  let x0 = W,
    y0 = H,
    x1 = 0,
    y1 = 0,
    full = true
  // Retire stroke footprints individually so moving a finger for a long time
  // cannot make an entire dry plate slide or re-upload on every frame.
  const patches = []
  let time = 0
  function empty() {
    x0 = W
    y0 = H
    x1 = y1 = 0
  }
  const rim = new Float32Array(N)
  function imprint(pt, { dt, zoom, mix, aspect }) {
    const fit = min(1, 3 / aspect),
      cx = ((pt.x - aspect * 0.5) * fit + 1.5) * H - 0.5,
      cy = pt.y * H - 0.5
    const dx = pt.dx * H * fit,
      dy = pt.dy * H,
      speed = Math.hypot(dx, dy)
    const pressure = clamp(pt.pressure || 0.5, 0, 1)
    const size = (19 + pressure * 7 + min(pt.age * 6, 2)) / sqrt(zoom)
    const steps = min(72, 1 + floor(speed / (size * 0.28)))
    const grip = 1 - exp(-(dt * 27 + speed * 0.13) / steps)
    const depth = size * (0.26 + 0.135 * pressure + 0.153 * min(1, pt.age * 2.7) + 0.075 * mix)
    const push = 0.59 * min(1, speed / (H * dt + 0.001))
    const vx = dx / (speed + 0.001),
      vy = dy / (speed + 0.001)
    for (let s = steps - 1; s >= 0; s--) {
      const x = cx - (dx * s) / steps,
        y = cy - (dy * s) / steps
      const center = base[clamp(Math.round(y), 0, H - 1) * W + clamp(Math.round(x), 0, W - 1)]
      const l = max(1, floor(x - 1.32 * size)),
        r = min(W - 2, ceil(x + 1.32 * size))
      const t = max(1, floor(y - 1.32 * size)),
        b = min(H - 2, ceil(y + 1.32 * size))
      if (l > r || t > b) continue
      x0 = min(x0, l)
      x1 = max(x1, r + 1)
      y0 = min(y0, t)
      y1 = max(y1, b + 1)
      let mass = 0,
        total = 0
      for (let row = t; row <= b; row++) {
        const v = (row - y) / size
        for (let col = l; col <= r; col++) {
          const u = (col - x) / size,
            d = u * u + v * v
          const i = col + row * W,
            j = i * 4
          rim[i] = 0
          if (d < 0.73) {
            const weight = 1 - d / 0.73
            const deform = clamp((center - base[i]) * 0.73, -5, 5) * weight * weight
            const amount = max(0, state[j] - base[i] + depth * weight * weight - deform) * grip
            mass += amount
            state[j] -= amount
            const stamp = min(1, grip * 2.7) * min(1, weight * 3)
            state[j + 1] += (u - state[j + 1]) * stamp
            state[j + 2] += (v - state[j + 2]) * stamp
            state[j + 3] += (1 - state[j + 3]) * stamp
          } else if (d < 1.72) {
            const mound = max(0, 1 - abs(sqrt(d) - 1.06) * 4.25)
            const m = mound * mound * (1 + push * (vx * u + vy * v))
            rim[i] = m
            total += m
          }
        }
      }
      const lift = mass / (total + 0.01)
      for (let row = t; row <= b; row++)
        for (let i = l + row * W, end = r + row * W; i <= end; i++)
          if (rim[i]) {
            const j = i * 4
            state[j] = min(base[i] + 26, state[j] + rim[i] * lift)
            state[j + 3] *= 1 - min(1, rim[i] * lift * 0.2)
          }
    }
  }
  // Clay below its yield slope holds shape. Added water lowers the yield
  // stress and allows relief left by a finger to level out progressively.
  function slump(mix, dt) {
    const yieldSlope = 0.72 * (1 - mix),
      step = 0.225 * min(1, dt * 65)
    const left = max(1, x0 - 1),
      right = min(W - 1, x1 + 1),
      top = max(1, y0 - 1),
      bottom = min(H - 1, y1 + 1)
    const relax = 1 - exp(-dt * mix * mix * 1.35)
    for (let y = top; y < bottom; y++) {
      for (let i = y * W + left, end = y * W + right; i < end; i++) {
        const j = i * 4,
          d = state[j] - base[i]
        const a = d - state[j + 4] + base[i + 1],
          b = d - state[j + W * 4] + base[i + W]
        const x = step * (a - clamp(a, -yieldSlope, yieldSlope))
        const v = step * (b - clamp(b, -yieldSlope, yieldSlope))
        delta[i] -= x + v + d * relax
        delta[i + 1] += x
        delta[i + W] += v
      }
    }
    for (let y = top; y <= bottom; y++) {
      for (let i = y * W + left, end = y * W + right; i <= end; i++) {
        state[i * 4] += delta[i]
        state[i * 4 + 3] *= 1 - relax
        delta[i] = 0
      }
    }
    x0 = left
    y0 = top
    x1 = right + 1
    y1 = bottom + 1
  }
  return {
    update(frame) {
      time += frame.dt
      empty()
      for (const pt of frame.points) imprint(pt, frame)
      if (x0 < x1) {
        const life = 0.29 + 1.14 * frame.mix
        patches.push({ x0, x1, y0, y1, end: time + life })
      }
      if (patches.length > 180) patches.shift()
      for (let i = patches.length - 1; i >= 0; i--) {
        const p = patches[i]
        if (p.end < time) {
          patches.splice(i, 1)
          continue
        }
        x0 = min(x0, p.x0 - 6)
        x1 = max(x1, p.x1 + 6)
        y0 = min(y0, p.y0 - 6)
        y1 = max(y1, p.y1 + 6)
      }
      if (x0 < x1) {
        slump(frame.mix, frame.dt)
        changed = true
      }
      if (full || x0 < x1) {
        gl.activeTexture(gl.TEXTURE1)
        gl.bindTexture(gl.TEXTURE_2D, tex)
        if (full) {
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGBA, gl.FLOAT, state)
          full = false
        } else {
          gl.pixelStorei(gl.UNPACK_ROW_LENGTH, W)
          gl.texSubImage2D(
            gl.TEXTURE_2D,
            0,
            x0,
            y0,
            x1 - x0,
            y1 - y0,
            gl.RGBA,
            gl.FLOAT,
            state,
            (y0 * W + x0) * 4,
          )
          gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0)
        }
      }
    },
    save,
    reset() {
      state.fill(0)
      for (let i = 0; i < N; i++) state[i * 4] = base[i]
      full = true
      changed = false
      patches.length = 0
      empty()
      try {
        localStorage.removeItem(key)
      } catch {}
    },
    dispose() {
      gl.deleteTexture(tex)
      gl.deleteTexture(dust)
    },
  }
}

export const shader = `
uniform highp sampler2D clay,dust;
float elevation(vec2 p){return texture(clay,p).r;}
vec3 material(vec2 p){
 vec2 t=p-vec2(uAspect*.5,0.);
 t.x*=min(1.,3./uAspect);
 vec2 st=vec2(t.x/3.+.5,t.y);
 vec2 d=vec2(1./864.,1./288.);
 vec4 info=texture(clay,st);
 vec2 grad=.5*vec2(elevation(st+vec2(d.x,0.))-elevation(st-vec2(d.x,0.)),
                    elevation(st+vec2(0.,d.y))-elevation(st-vec2(0.,d.y)));
 vec3 key=normalize(vec3(-.58,-.94,.51));
 // Small motion buffers cannot resolve individual flecks. Retain geometric
 // shadows and fingerprints, restoring the full roughness at rest.
 bool coarse=uRes.x*uRes.y<220000.;
 float horizon=0.;
 for(int i=0;i<(coarse?3:6);i++){
  float dist=2.*exp2(float(i)*(coarse?1.92:.96));
  horizon=max(horizon,(elevation(st+d*key.xy*dist)-info.x)/dist);
 }
 float direct=1.-smoothstep(.24,.65,horizon);
 vec2 q=t-vec2(.097,.475);
 q=vec2(q.x+.14*q.y,1.26*q.y+.05*t.x);
 float radius=length(q);
 vec4 grit=texture(dust,t*1.25),fine=coarse?vec4(.5):texture(dust,t*4.83);
 vec4 broad=texture(dust,t*.069);
 float vein=coarse?.5:texture(dust,vec2(radius*3.21+.00016*broad.r,broad.b*.031)).x;
 grad+=(fine.rg-.5)*.23+(grit.rg-.5)*.091+normalize(q+.0001)*(vein-.5)*.128;
 vec2 pad=info.yz;
 pad.y+=.31-.22*pad.x+.12*pad.x*pad.x;
 float arc=length(pad*vec2(1.3,.82));
 float printLine=sin(arc*75.+grit.b*.16+2.7*pad.x);
 grad+=normalize(pad+.001)*info.w*printLine*(.058+.15*smoothstep(1.,4.,uZoom));
 vec3 normal=normalize(vec3(-grad,1.));
 float diffuse=clamp(dot(key,normal),0.,1.)*direct;
 float ao=clamp(.82-horizon*.57+.014*info.x,.23,1.);
 vec3 albedo=vec3(.672,.337,.237);
 albedo*=.91+.11*broad.x+.08*vein+.09*(fine.b-.5)+.06*(grit.r-.5);
 vec3 color=albedo*(ao*.69+diffuse*.78);
 vec3 mid=normalize(key+vec3(0.,0.,1.));
 float glint=max(0.,dot(mid,normal));
 float shine=pow(glint,24.)*(.175+.22*uMix)+pow(glint,171.)*(.089+.38*uMix);
 color*=1.-.17*uMix;
 color+=vec3(1.,.83,.71)*shine*direct;
 color+=vec3(.18,.123,.105)*pow(1.-normal.z,1.6);
 float pits=smoothstep(.81,.98,grit.a)*smoothstep(.42,.9,broad.a);
 color*=1.-.42*pits-.13*smoothstep(.76,.96,fine.a);
 color+=.044*smoothstep(.72,.97,grit.b)*fine.r;
 color+=vec3(.68,.43,.28)*.075*(broad.rgb-.54);
 return color;
}
`
