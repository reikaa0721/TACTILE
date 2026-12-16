// Ice records impact sites, not pixels. The same seeded impacts rebuild a plate
// across viewports and sessions. x is measured from the plate's centre.
const KEY = 'tactile.ice.2',
  H = 1280,
  W = 3072
const rand = (seed) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296

export function create(gl, program) {
  const field = new Uint8Array(W * H * 4)
  let x0 = 0,
    y0 = 0,
    x1 = W,
    y1 = H
  const params = gl.getUniformLocation(program, 'pulse[0]')
  const tex = (name, unit, w, h, data, wrap) => {
    const t = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap)
    gl.uniform1i(gl.getUniformLocation(program, name), unit)
    return t
  }
  let rng = rand(741)
  const noise = new Uint8Array(256 * 256 * 4)
  for (let i = 0; i < noise.length; i++) noise[i] = rng() * 256
  const grains = tex('iceNoise', 2, 256, 256, noise, gl.REPEAT)
  const cracks = tex('iceMap', 1, W, H, null, gl.CLAMP_TO_EDGE)
  const pulses = new Float32Array(24)
  let contacts = new Map(),
    growing = [],
    history = []

  // A cleft scatters light on its lip (red), through the wall (green)
  // and projects a second, dark edge below the plate (blue).
  function fissure(x, y, theta, len, width, r, level, delay, speed) {
    let left = len
    const wall = width * (3 + r() * 5),
      slant = theta + Math.PI * 0.5 + (r() - 0.5) * 0.9
    const a = Math.cos(slant),
      b = Math.sin(slant)
    let d = wall * 0.7,
      heading = theta
    const pieces = []
    while (left > 0 && x > -100 && x < W + 100 && y > -100 && y < H + 100) {
      const step = Math.min(left, 3 + r() * Math.min(36, len * 0.09))
      const angle = heading + (r() - 0.5) * 0.27
      const X = x + Math.cos(angle) * step,
        Y = y + Math.sin(angle) * step
      const k = Math.sqrt(left / len)
      const next = (d * 0.68 + wall * k * (0.1 + r() * 0.43)) * Math.min(1, (left - step) * 0.03)
      pieces.push({
        x,
        y,
        X,
        Y,
        ax: x + a * d,
        ay: y + b * d,
        bx: X + a * next,
        by: Y + b * next,
        w: width * k * (0.18 + r() * 0.89) * Math.min(1, left * 0.013 + 0.16),
        l: r(),
        time: delay + (len - left) / speed,
      })
      if (level > 0 && k > 0.32 && r() < (step / len) * 4) {
        const side = r() < 0.5 ? -1 : 1
        fissure(
          x,
          y,
          heading + side * (0.31 + r() * 0.89),
          len * (0.08 + r() * 0.29) * k,
          width * 0.41,
          r,
          level - 1,
          delay + (len - left) / speed,
          speed * 0.76,
        )
        heading -= side * 0.16
      }
      if (r() < 0.16) heading += (r() - 0.5) * 0.52
      x = X
      y = Y
      d = next
      left -= step
    }
    growing.push({ pieces, i: 0, age: 0 })
  }
  // Rasterise a tapered wedge in a local coordinate system. Only upload
  // pixels in the active crack bounds, not a full plate every frame.
  function draw({ x, y, X, Y, ax, ay, bx, by, w, l }) {
    const du = X - x,
      dv = Y - y,
      inv = 1 / Math.max(0.001, Math.hypot(du, dv))
    const U = du * inv,
      V = dv * inv
    // Neighbouring facets share one extrusion direction, avoiding holes.
    const slope =
      ((ay - y + by - Y) * V + (ax - x + bx - X) * U) /
      Math.max(0.05, (ay - y + by - Y) * U - (ax - x + bx - X) * V)
    const d0 = (ay - y) * U - (ax - x) * V,
      d1 = (by - Y) * U - (bx - X) * V
    const m = Math.ceil(w + 1)
    const xMin = Math.max(0, Math.floor(Math.min(x, X, ax, bx)) - m),
      xMax = Math.min(W, Math.ceil(Math.max(x, X, ax, bx)) + m)
    const yMin = Math.max(0, Math.floor(Math.min(y, Y, ay, by)) - m),
      yMax = Math.min(H, Math.ceil(Math.max(y, Y, ay, by)) + m)
    x0 = Math.min(x0, xMin)
    y0 = Math.min(y0, yMin)
    x1 = Math.max(x1, xMax)
    y1 = Math.max(y1, yMax)
    const scatter = 35 + l * 88
    for (let j = yMin; j < yMax; j++) {
      let i = (j * W + xMin) * 4
      for (let k = xMin; k < xMax; k++, i += 4) {
        const d = (j - y) * U - (k - x) * V
        const t = ((k - x) * U + (j - y) * V - d * slope) * inv
        if (t < -0.01 || t > 1.01) continue
        const edge = Math.abs(d),
          depth = d0 + (d1 - d0) * t
        if (edge < w * 0.47 + 0.69) {
          const a = (w * 0.47 + 0.69 - edge) * Math.min(233, 114 + w * 189)
          field[i] = Math.max(field[i], Math.min(a, 232))
        }
        if (d >= 0 && d < depth && w > 0.19) {
          field[i + 1] = Math.max(field[i + 1], scatter + (t < 0.05 ? 23 : 0))
        }
        if (Math.abs(d - depth) < w * 0.8 && w > 0.41) field[i + 2] = 193
      }
    }
  }
  function grow(dt) {
    growing = growing.filter((g) => {
      g.age += dt
      const path = g.pieces
      while (g.i < path.length && path[g.i].time <= g.age) draw(path[g.i++])
      return g.i < path.length
    })
  }
  function impact([x, y, dir, force, seed]) {
    const r = rand(seed)
    const n = 2 + Math.floor(force * 5)
    for (let j = 0; j < n; j++) {
      const angle = dir + ((j + r() * 0.7) * Math.PI * 2) / n
      fissure(
        x * H + W * 0.5,
        y * H,
        angle,
        H * (0.08 + r() * 0.31) * force,
        2 * force + 0.37,
        r,
        1,
        0,
        440 + force * 1120,
      )
    }
  }
  function fresh() {
    field.fill(0)
    growing = []
    contacts.clear()
    pulses.fill(0)
    const r = rand(243)
    for (const [x, y, a, length, w] of [
      [-0.9, 0.92, -0.44, 1.7, 8],
      [-0.46, -0.1, 1.1, 1.23, 4],
      [0.33, -0.1, 1.92, 0.65, 3],
      [0.9, 0.81, -2.45, 0.78, 4],
      [-0.84, 0.05, 0.58, 0.81, 1.6],
      [0.67, 1.01, -2.68, 1.1, 2.3],
    ])
      fissure(x * H + W * 0.5, y * H, a, length * H, w, r, 3, 0, 1e3)
    grow(Infinity)
    for (const e of history) {
      impact(e)
      grow(Infinity)
    }
    x0 = y0 = 0
    x1 = W
    y1 = H
  }
  try {
    const a = JSON.parse(localStorage.getItem(KEY))
    if (Array.isArray(a))
      history = a
        .filter(
          (e) =>
            Array.isArray(e) && e.length === 5 && e.every(Number.isFinite) && e[3] > 0 && e[3] <= 1.4,
        )
        .slice(-60)
  } catch {}
  fresh()
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(history))
    } catch {}
  }
  return {
    reset() {
      history = []
      fresh()
      save()
    },
    save,
    dispose() {
      gl.deleteTexture(cracks)
      gl.deleteTexture(grains)
    },
    update(frame) {
      const { dt, points, aspect, mix, zoom } = frame
      let next = new Map()
      for (let i = 2; i < pulses.length; i += 4) pulses[i] += dt
      for (const p of points.slice(0, 6)) {
        const x = p.x - aspect * 0.5,
          y = p.y
        const old = contacts.get(p.id)
        if (old && Math.hypot(old.x - x, old.y - y) < 0.117 / zoom && old.age + 0.56 > p.age) {
          next.set(p.id, old)
          continue
        }
        const speed = Math.min(1, Math.hypot(p.dx, p.dy) / Math.max(0.005, dt))
        const force =
          Math.min(1.4, (old ? 0.34 : 0.76) + 0.36 * speed + 0.44 * (p.pressure || 0.45)) /
          Math.sqrt(zoom)
        pulses.copyWithin(4, 0, 20)
        pulses.set([x, y, 0, history.length < 60 ? force : force * 2])
        // Once saturated, a crazed plate still bends with pressure.
        if (mix < 0.94 && history.length < 60) {
          const seed = (Math.random() * 2147483647) | 0
          const event = [
            x,
            y,
            speed > 0.02 ? Math.atan2(p.dy, p.dx) : seed,
            force * (1 - 0.86 * mix),
            seed,
          ]
          impact(event)
          frame.impact = { force: event[3], x: p.x }
          history.push(event)
        }
        next.set(p.id, { x, y, age: p.age })
      }
      contacts = next
      grow(dt)
      gl.uniform4fv(params, pulses)
      gl.activeTexture(gl.TEXTURE2)
      gl.bindTexture(gl.TEXTURE_2D, grains)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, cracks)
      if (x1 > x0 && y1 > y0) {
        gl.pixelStorei(gl.UNPACK_ROW_LENGTH, W)
        gl.texSubImage2D(
          gl.TEXTURE_2D,
          0,
          x0,
          y0,
          x1 - x0,
          y1 - y0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          field,
          (y0 * W + x0) * 4,
        )
        gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0)
        x0 = W
        y0 = H
        x1 = y1 = 0
      }
    },
  }
}

export const shader = `
uniform sampler2D iceMap,iceNoise;
uniform vec4 pulse[6];
vec4 rough(vec2 p){return texture(iceNoise,p/256.);}
vec3 plate(vec2 p){
  vec2 uv=vec2(p.x*0.4166667+.5,p.y);
  vec2 edge=abs(uv-.5);
  return texture(iceMap,uv).rgb*(1.-smoothstep(.49,.501,max(edge.x,edge.y)));
}
float bubble(vec2 p){
  vec2 cell=floor(p);
  vec4 n=rough(cell+.5);
  vec2 r=fract(p)-.3-.4*n.xy;
  r.y*=1.47;
  float size=n.z*n.z*.13;
  float dist=length(r);
  float light=clamp(r.y/.054+.47,.05,1.);
  float rim=1.-smoothstep(.0,.028,abs(dist-size));
  float pin=1.-smoothstep(.0,.036,length(r+vec2(size*.52,size*.47)));
  return (rim*light+pin*.7-.26*(1.-smoothstep(size,size+.02,dist)))*smoothstep(.54,.8,n.w)*smoothstep(.48,.77,n.z);
}
vec3 material(vec2 p){
  p.x-=.5*uAspect;
  float slope=0.;
  vec2 offset=vec2(0.);
  for(int i=0;i<6;i++){
    vec4 w=pulse[i];
    if(w.z>1.5 || w.w==0.) continue;
    vec2 r=p-w.xy;
    float len=length(r);
    float phase=len-(w.z*.55);
    float damp=w.w*exp(-phase*phase*102.-w.z*3.8);
    float s=sin(phase*121.)*damp;
    offset+=r/(len+.02)*s;
    slope+=s;
  }
  p+=offset*(.003+.034*uMix);
  vec2 v=mat2(.8,.6,-.6,.8)*p;
  vec4 f=rough(v*3.)*.42+rough(v*7.2)*.23+rough(v*16.)*.14+rough(v*32.)*.09+
    rough(v*65.)*.06+rough(v*137.)*.04+rough(v*293.)*.02;
  vec4 g=rough(v*600.);
  vec4 highN=rough(v*1660.);
  vec2 warp=(f.xy-.5)*.019+(g.xy-.5)*.0018+(highN.yz-.5)*.00044;
  vec3 c=plate(p+warp);
  vec3 deep=plate(p+warp*5.+vec2(-.019,-.044));
  vec3 farC=plate(p+warp*9.+vec2(.164,-.171));
  float caustic=pow(1.-min(1.,abs(f.r+f.g-1.)),9.);
  float light=clamp(.68-p.y*.41+p.x*.12+f.b*.92-f.g*.7,0.,1.);
  float frost=smoothstep(.48,.74,f.r+(g.g-.5)*.13);
  float scatter=.15+light*.45+caustic*.22+frost*.49+farC.g*.32+deep.g*.49;
  vec3 color=mix(vec3(.012,.032,.06),vec3(.31,.66,.78),pow(scatter,2.1)*light);
  color*=1.-deep.b*.59-c.b*.62;
  color+=vec3(.18,.38,.45)*(deep.r*.73+farC.r*.4);
  color+=vec3(.58,.77,.88)*c.g*(.49+f.r+g.y*.62);
  color+=vec3(.81,.92,1.)*c.r*(.65+f.b);
  float speck=smoothstep(.83,.97,g.z)+smoothstep(.8,.96,highN.x);
  color+=vec3(.68,.86,.94)*speck*(frost*.62+c.g+.13);
  color+=vec3(.75,.9,1.)*(bubble(v*18.)+bubble(v*59.))*(.32+frost*.55);
  color+=.047*(highN.a-.5)+.23*frost*frost;
  color+=vec3(.72,.91,1.)*max(0.,slope)*(.19+.61*uMix);
  return color;
}
`
