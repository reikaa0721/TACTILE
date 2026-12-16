// Height units are grid spacings. A stroke displaces grains into a raised rim.
// Above the angle of repose, neighbouring cells exchange excess height.
const H = 224,
  W = 3 * H,
  length = W * H
const key = 'tactile.drift.2'
const { sin, cos, min, max, abs, ceil, floor } = Math

export function create(gl, program) {
  const tex = gl.createTexture(),
    location = gl.getUniformLocation(program, 'sand')
  gl.activeTexture(gl.TEXTURE1)
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R16F, W, H)
  const base = new Float32Array(length),
    h = new Float32Array(length)
  const v = new Float32Array(length),
    dh = new Float32Array(length)
  for (let i = 0; i < length; i++) {
    const x = ((i % W) - W * 0.5) / H,
      y = (floor(i / W) - H * 0.5) / H
    const a =
      y +
      0.35 * x +
      0.065 * sin(6 * x + 3 * y) +
      0.028 * cos(10 * y - 3 * x) +
      0.014 * sin(16 * x + 10 * y)
    const b = 24 * a + 1.8 * sin(5 * a + 3 * x) + 0.1 * cos(32 * x + 22 * a)
    const moon = (0.5 + 0.5 * cos(b + 0.53 * cos(b))) ** 1.4
    const ripples = sin(98 * a + 1.6 * sin(12 * x + 6 * y) + 0.5 * cos(22 * a))
    base[i] =
      (moon * (0.053 + 0.016 * sin(7 * x - 8 * y)) +
        0.002 * ripples * (1 - moon) +
        0.013 * sin(13 * y - 4 * x) +
        0.022 * cos(7 * x + 3 * y) +
        0.0007 * cos(71 * x + 7 * y) * sin(49 * y - 12 * x)) *
      H
  }
  let changed = false,
    dirty = true,
    sleep = 0
  h.set(base)
  try {
    const data = localStorage.getItem(key)
    if (data?.length === length) {
      for (let i = 0; i < length; i++) h[i] += (data.charCodeAt(i) - 32768) / 500
      changed = true
    }
  } catch {}

  function carve(pt, frame) {
    const { zoom, aspect, dt, mix } = frame
    const fit = min(1, 3 / aspect),
      dx = pt.dx * fit,
      dy = pt.dy
    const cx = ((pt.x - aspect * 0.5) * fit + 1.5) * H,
      cy = pt.y * H
    const force = pt.pressure || 0.5
    const size = (14 + 5 * force) / Math.sqrt(zoom)
    const speed = Math.hypot(dx, dy) * H
    const steps = min(100, 1 + floor(speed / (size * 0.32)))
    const pressure = 1 - Math.exp((-25 * dt) / steps - (0.14 * speed) / steps)
    const depth = size * (0.37 + 0.31 * force + 0.19 * min(1, pt.age * 3))
    for (let step = 0; step < steps; step++) {
      const x = cx - (dx * H * step) / steps,
        y = cy - (dy * H * step) / steps
      const x0 = max(1, floor(x - size * 1.38)),
        x1 = min(W - 2, ceil(x + size * 1.38))
      const y0 = max(1, floor(y - size * 1.38)),
        y1 = min(H - 2, ceil(y + size * 1.38))
      let mass = 0,
        ring = 0
      for (let b = y0; b <= y1; b++)
        for (let a = x0; a <= x1; a++) {
          const i = a + b * W,
            r = Math.hypot(a - x, b - y) / size
          if (r < 0.88) {
            const moved = max(0, h[i] - base[i] + depth * (1 - r * r * 1.29) ** 2) * pressure
            h[i] -= moved
            v[i] = max(-2, v[i] - 0.32 * mix * moved)
            mass += moved
          } else ring += max(0, 1 - abs(r - 1.12) * 4)
        }
      if (!ring) continue
      for (let b = y0; b <= y1; b++)
        for (let a = x0; a <= x1; a++) {
          const i = a + b * W,
            r = Math.hypot(a - x, b - y) / size
          const rise = (max(0, 1 - abs(r - 1.12) * 4) * mass) / ring
          h[i] = min(base[i] + 18, h[i] + rise)
          v[i] = min(2, v[i] + 0.32 * mix * rise)
        }
    }
    changed = true
    sleep = 1.4 + mix * 2.8
  }
  function flow(mix, dt) {
    const limit = 0.75 - 0.68 * mix,
      slide = 0.19 - 0.105 * mix
    const step = min(1, dt * 60),
      decay = Math.exp(-dt * (1.6 + 20 * (1 - mix)))
    for (let i = W; i < length - W; i++) {
      if (
        i % W === W - 1 ||
        (h[i] === base[i] && h[i + 1] === base[i + 1] && h[i + W] === base[i + W] && !mix)
      )
        continue
      const a = h[i] - h[i + 1],
        b = h[i] - h[i + W]
      const x = (a > limit ? a - limit : a < -limit ? a + limit : 0) * slide * step
      const y = (b > limit ? b - limit : b < -limit ? b + limit : 0) * slide * step
      dh[i] -= x + y
      dh[i + 1] += x
      dh[i + W] += y
      if (mix > 0) {
        const d = h[i] - base[i]
        const lap =
          h[i - 1] +
          h[i + 1] +
          h[i - W] +
          h[i + W] -
          4 * d -
          base[i - 1] -
          base[i + 1] -
          base[i - W] -
          base[i + W]
        v[i] = decay * (v[i] + step * mix * (0.175 * lap - 0.011 * d))
        dh[i] += v[i] * mix * step
      }
    }
    for (let i = W; i < length - W; i++) h[i] = min(base[i] + 28, max(base[i] - 28, h[i] + dh[i]))
    dh.fill(0)
  }
  return {
    update(frame) {
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.uniform1i(location, 1)
      for (const pt of frame.points) carve(pt, frame)
      if (sleep > 0) {
        flow(frame.mix, frame.dt)
        sleep -= frame.dt
        dirty = true
      }
      if (dirty) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RED, gl.FLOAT, h)
        dirty = false
      }
    },
    reset() {
      h.set(base)
      v.fill(0)
      dirty = true
      sleep = 0
      changed = false
      try {
        localStorage.removeItem(key)
      } catch {}
    },
    save() {
      if (!changed) return
      let data = ''
      for (let i = 0; i < length; i++)
        data += String.fromCharCode(32768 + Math.round((h[i] - base[i]) * 500))
      try {
        localStorage.setItem(key, data)
      } catch {}
    },
    dispose() {
      gl.deleteTexture(tex)
    },
  }
}
export const shader = `
uniform highp sampler2D sand;
float bed(vec2 p){return texture(sand,vec2(p.x/3.+.5,p.y)).r;}
vec3 hashSand(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yxz+33.33);
  return fract((q.xxy+q.yzz)*q.zyx);
}
vec3 material(vec2 p){
  vec2 t=p-vec2(.5*uAspect,0.);
  t.x*=min(1.,3./uAspect);
  vec2 d=vec2(1./224.,0.);
  float h=bed(t);
  vec2 grad=.5*vec2(bed(t+d.xy)-bed(t-d.xy),bed(t+d.yx)-bed(t-d.yx));
  vec3 n=normalize(vec3(-grad,1));
  vec3 light=normalize(vec3(-.55,-1,.5));
  float occ=0.;
  for(int i=0;i<7;i++){
    float dist=2.*exp2(float(i)*.81);
    occ=max(occ,(bed(t+light.xy*dist*d.x)-h)/dist);
  }
  float sun=1.-smoothstep(.25,.65,occ);
  vec2 cells=mat2(.8,-.6,.6,.8)*t*414.;
  vec3 seed=vec3(.5);
  vec2 grain=vec2(1.);
  float best=2.;
  for(int a=0;a<2;a++) for(int b=0;b<2;b++){
    vec2 cell=floor(cells)+vec2(a,b);
    vec3 offset=hashSand(cell);
    vec2 delta=cells-cell-.94*(offset.xy-.5);
    float l=dot(delta,delta)*(.72+.5*offset.z);
    if(l<best){
      best=l;
      grain=delta;
      seed=offset;
    }
  }
  float edge=1.-smoothstep(.05,.38,best);
  float sparkle=seed.z+dot(-grain,vec2(.45,.6));
  float dust=hashSand(floor(cells*3.1)).x;
  float diffuse=max(0.,dot(n,light));
  float lit=pow(diffuse,.72)*sun;
  float ambient=clamp(.58-.5*occ+.025*h,.04,1.);
  vec3 color=mix(vec3(.12,.050,.028),vec3(.52,.29,.115),ambient);
  color+=lit*vec3(.54,.50,.39);
  color*=.90+.20*seed.z+.23*(edge-.58)+.19*(sparkle-.5)+.18*(dust-.5);
  color+=pow(max(0.,(sparkle-.85)*1.51),3.)*sun*1.5;
  vec3 r=reflect(vec3(0.,0.,-1.),n);
  color*=1.-uMix*.21;
  color+=uMix*(vec3(.67,.83,.92)*pow(max(0.,dot(r,light)),16.)+.48*pow(max(0.,1.-n.z),1.35));
  return color;
}`
