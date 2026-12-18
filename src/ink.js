// Incompressible ink on a shallow sheet. A third, blue-black ink is described
// at fragment resolution in material coordinates advected by the same flow.
const H = 144
const { min, max, floor, exp } = Math

export function create(gl, program) {
  const textures = []
  function sampler(unit, name, tiled) {
    const tex = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.uniform1i(gl.getUniformLocation(program, name), unit)
    for (const dir of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, dir, tiled ? gl.REPEAT : gl.CLAMP_TO_EDGE)
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR)
    textures.push(tex)
    return tex
  }
  sampler(2, 'speckles', true)
  let seed = 439
  const pixels = new Uint8Array(256 * 256 * 4)
  for (let i = 0; i < pixels.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    pixels[i] = seed >>> 24
  }
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
  const tex = sampler(1, 'flow', false)
  let W, N, u, v, u1, v1, p, p1, div, curl, dye, advected
  let active = false
  function init(w) {
    W = w
    N = H * W
    const field = () => new Float32Array(N)
    u = field()
    v = field()
    u1 = field()
    v1 = field()
    p = field()
    p1 = field()
    div = field()
    curl = field()
    dye = new Float32Array(N * 4)
    advected = new Float32Array(N * 4)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, W, H, 0, gl.RGBA, gl.FLOAT, dye)
    active = false
  }

  function inject({ x, y, dx, dy, age, pressure, id }, { aspect, dt, mix, zoom }) {
    dt = max(dt, 0.001)
    const sx = W / aspect,
      speed = Math.hypot(dx, dy) / dt
    const fit = min(1, 0.62 + 0.43 * aspect)
    const r = (fit * H * (0.058 + 0.018 * pressure + 0.018 * min(1, age))) / Math.sqrt(zoom)
    const turns = min(20, 1 + floor((speed * dt * H) / (r * 0.42)))
    const impulse = (min(1, 1.8 / (speed + 0.001)) * 0.4) / turns
    const spin = ((id % 2 === 0 ? -1 : 1) * dt * H * (7 + min(11, speed * 5))) / turns
    for (let j = 0; j < turns; j++) {
      const cx = (x - (dx * j) / turns) * sx - 0.5,
        cy = (y - (dy * j) / turns) * H - 0.5
      const radius = r * (1.75 + mix * 1.35)
      for (let b = max(1, floor(cy - radius)); b < min(H - 1, cy + radius); b++)
        for (let a = max(1, floor(cx - radius)); a < min(W - 1, cx + radius); a++) {
          const i = a + b * W,
            X = (a - cx) / r,
            Y = (b - cy) / r,
            d = X * X + Y * Y
          const f = exp(-2 * d)
          // Feed a vortex pair by entrainment, plus a little directed rotation.
          // The field concentrates pigment in alternating inward streams, with
          // weaker outward return currents between spokes.
          const spoke = mix ? Math.cos(10 * Math.atan2(Y, X) + 2 * d) : 0
          const pull = (mix * dt * H * 6.3 * exp(-0.56 * d) * (1 + spoke * 1.4)) / turns
          u[i] += (((dx * sx) / dt) * impulse - Y * spin) * f - X * pull
          v[i] += (((dy * H) / dt) * impulse + X * spin) * f - Y * pull
          const amount = exp(-6.3 * d) * (1.4 + pressure + min(1.3, speed)) * 0.38 * min(1, dt * 65)
          const black = 0.51 + 0.39 * Math.tanh(((0.58 * dy - dx) * 1.46) / dt)
          // The two pigments have different diffusion rates.
          dye[i * 4 + 2] = min(2.5, dye[i * 4 + 2] + amount * (1 - black))
          dye[i * 4 + 3] = min(2.5, dye[i * 4 + 3] + amount * black + max(0, spoke) * pull * 0.056)
        }
    }
  }
  function step(dt, mix) {
    // Jacobi projection of a damped velocity field with curl confinement.
    for (let row = W; row < N - W; row += W)
      for (let i = row + 1; i < row + W - 1; i++) {
        curl[i] = 0.5 * (v[i + 1] - v[i - 1] - u[i + W] + u[i - W])
        div[i] = 0.5 * (u[i + 1] - u[i - 1] + v[i + W] - v[i - W])
      }
    for (let k = 0; k < 6; k++) {
      for (let row = W; row < N - W; row += W)
        for (let i = row + 1; i < row + W - 1; i++)
          p1[i] = 0.25 * (p[i + 1] + p[i - 1] + p[i + W] + p[i - W] - div[i])
      const swap = p
      p = p1
      p1 = swap
    }
    const damping = exp(-0.8 * dt),
      restore = exp(-0.49 * dt)
    for (let y = 1; y < H - 1; y++)
      for (let x = 1, i = y * W + 1; x < W - 1; x++, i++) {
        const a = Math.abs(curl[i + 1]) - Math.abs(curl[i - 1])
        const b = Math.abs(curl[i + W]) - Math.abs(curl[i - W])
        const f = (dt * 16 * curl[i]) / Math.sqrt(0.05 + a * a + b * b)
        u[i] = min(260, max(-260, u[i] - 0.5 * (p[i + 1] - p[i - 1]) + b * f))
        v[i] = min(260, max(-260, v[i] - 0.5 * (p[i + W] - p[i - W]) - a * f))
      }
    // Bilinear semi-Lagrangian backtraces. Store a displacement rather than
    // absolute coordinates to maintain high UV precision with half floats.
    for (let y = 1; y < H - 1; y++)
      for (let x = 1, i = y * W + 1; x < W - 1; x++, i++) {
        const X = min(W - 1.001, max(0.001, x - u[i] * dt)),
          Y = min(H - 1.001, max(0.001, y - v[i] * dt))
        const s = X | 0,
          t = Y | 0,
          xx = X - s,
          yy = Y - t
        const a = (1 - xx) * (1 - yy),
          b = xx * (1 - yy),
          c = (1 - xx) * yy,
          d = xx * yy
        const q = s + t * W
        u1[i] = damping * (a * u[q] + b * u[q + 1] + c * u[q + W] + d * u[q + W + 1])
        v1[i] = damping * (a * v[q] + b * v[q + 1] + c * v[q + W] + d * v[q + W + 1])
        for (let m = 0; m < 4; m++) {
          const l = i * 4 + m,
            j = q * 4 + m
          const value = a * dye[j] + b * dye[j + 4] + c * dye[j + 4 * W] + d * dye[j + 4 * W + 4]
          if (m < 2) advected[l] = (value + (m === 0 ? X - x : Y - y) / H) * restore
          else {
            const diffuse = dt * (m === 2 ? 2.6 : 1.5) * (1 - 0.75 * mix)
            const neighbors = dye[l + 4] + dye[l - 4] + dye[l + 4 * W] + dye[l - 4 * W]
            advected[l] = (value * (1 - 4 * diffuse) + neighbors * diffuse) * (1 - 0.21 * dt)
          }
        }
      }
    let next = u
    u = u1
    u1 = next
    next = v
    v = v1
    v1 = next
    next = dye
    dye = advected
    advected = next
  }

  return {
    update(frame) {
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, tex)
      const width = max(48, min(384, Math.round(H * frame.aspect)))
      if (W !== width) init(width)
      if (frame.points.length) active = true
      if (active) {
        for (const point of frame.points) inject(point, frame)
        step(frame.dt, frame.mix)
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGBA, gl.FLOAT, dye)
      }
    },
    reset() {
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, tex)
      init(W || H)
    },
    dispose() {
      for (const t of textures) gl.deleteTexture(t)
    },
  }
}

export const shader = `
uniform highp sampler2D flow;
uniform sampler2D speckles;
vec4 n(vec2 p){return texture(speckles,p/256.)-.5;}
vec2 swirl(vec2 p, vec2 center, float size, float strength){
  vec2 d=p-center;
  float t=exp(-dot(d,d)/(size*size))*strength;
  float c=cos(t),s=sin(t);
  return center+mat2(c,s,-s,c)*d;
}
float spatter(vec2 coord,float threshold){
  vec4 s=n(floor(coord)+.5)+.5;
  float size=.013+.24*pow(s.z,7.);
  float r=length(fract(coord)-s.xy*.46-.27);
  return smoothstep(threshold,.98,s.w)*(1.-smoothstep(size*.7,size+.022,r));
}
vec3 material(vec2 p){
  vec2 aspect=vec2(uAspect,1.);
  vec2 q=p-.5*aspect;
  vec4 grain=n(q*1320.);
  vec4 fiber=n(mat2(.8,.6,-.6,.8)*q*vec2(2700.,370.));
  vec4 f=n(q*540.)*.0015+n(q*181.)*.004+n(q*87.)*.009+n(q*38.)*.024+n(q*17.)*.049;
  vec4 ink=texture(flow,(p+f.xy*.26)/aspect);
  // Bend the crop toward the image plane on narrow screens.
  vec2 drift=ink.xy;
  vec2 uv=(q+drift+f.xy*.77)*vec2(1.+.76*max(0.,1.-uAspect),1.);
  uv+=vec2(.18,-.03)*max(0.,1.-uAspect);
  uv=swirl(uv,vec2(.21,-.055),.35,-3.1);
  uv=swirl(uv,vec2(-.31,.15),.28,3.6);
  uv=swirl(uv,vec2(.02,-.18),.155,4.2);
  uv=swirl(uv,vec2(-.11,.16),.18,-5.3);
  uv=swirl(uv,vec2(.47,-.22),.15,3.9);
  vec4 cloud=n(uv*4.1)*.65+n(uv*9.)*.34+n(uv*24.)*.15+n(uv*74.)*.05+grain*.02;
  vec2 w=uv+cloud.xy*.15;
  float d=abs(w.y+w.x*.37+.068*sin(w.x*9.));
  float stain=.16-d+cloud.z*.16+f.w*.4;
  float density=smoothstep(-.14,.143,stain)+.17*cloud.w;
  float folds=sin(stain*108.+4.*cloud.y);
  density+=(.19*folds+.06*sin(246.*stain+5.*cloud.z))*smoothstep(-.23,.06,stain);
  float rim=exp(-abs(stain+.011)*130.)+.47*exp(-abs(stain+.082)*230.);
  float halo=smoothstep(-.28,-.054,stain)*(1.-smoothstep(.0,.19,stain));
  float spots=spatter(uv*22.,.57)+spatter(q*112.,.57);
  density+=.38*halo*spots;
  float plume=ink.w+ink.z;
  float tide=sin(plume*14.+cloud.w*3.+f.x*19.);
  float pigment=max(0.,density+.23*rim+ink.w*(.83+.16*tide));
  float red=ink.z*(1.+.14*tide+.97*f.z);
  vec3 paper=vec3(.88,.861,.81)+grain.x*.054+fiber.x*.056+f.z*.51;
  vec3 dark=vec3(.019,.025,.035);
  vec3 rgb=mix(paper,vec3(.075,.22,.273),smoothstep(-.02,.67,pigment));
  rgb=mix(rgb,dark,smoothstep(.41,.94,pigment));
  vec3 vermilion=mix(vec3(.8,.32,.09),vec3(.43,.05,.017),smoothstep(.38,2.3,red));
  rgb=mix(rgb,vermilion,smoothstep(.04,.84,red*(.91+cloud.x*.64+f.z*3.))*exp(-ink.w*.9));
  float edge=exp(-abs(plume-.35-f.z)*38.);
  float ore=exp(-abs(ink.w-.82-f.x)*16.);
  float veins=rim*max(0.,cloud.x*3.7+grain.z+2.5*f.y)+.58*spots*smoothstep(.21,.96,density);
  veins+=max(0.,edge*(.4+cloud.z+grain.w)+ore*(.27+uMix*.6+grain.y));
  // A metallic glint where the magnetic pigment concentrates.
  vec3 glint=mix(vec3(1.,.76,.38),vec3(.64,.92,.96),uMix);
  rgb=mix(rgb,glint,min(1.,veins));
  rgb+=.052*grain.z;
  return rgb;
}
`
