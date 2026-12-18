// A capillary wave and a relaxing displacement field for the film thickness.
// The square simulation in local bubble coordinates also covers the rim.
const N = 160
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x))
export function create(gl, program) {
  const tex = gl.createTexture()
  gl.activeTexture(gl.TEXTURE1)
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE)
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, N, N)
  gl.uniform1i(gl.getUniformLocation(program, 'waves'), 1)
  const stretch = gl.getUniformLocation(program, 'stretch'),
    opening = gl.getUniformLocation(program, 'opening')
  const field = new Float32Array(N * N * 4),
    height = new Float32Array(N * N),
    speed = height.slice()
  let a = 0,
    b = 0,
    va = 0,
    vb = 0,
    burst = -1,
    bx = 0,
    by = 0,
    wear = 0,
    block = false
  function reset() {
    field.fill(0)
    height.fill(0)
    speed.fill(0)
    a = b = va = vb = wear = 0
    block = false
    burst = -1
  }
  function update(frame) {
    const { points, aspect, dt, mix } = frame
    const scale = Math.min(0.4, aspect * 0.432)
    let sx = 0,
      sy = 0
    if (!points.length) block = false
    if (burst >= 0) {
      burst += dt
      if (burst > 1.4) {
        reset()
        block = points.length > 0
      }
    }
    let abrasion = 0
    if (burst < 0 && !block)
      for (const p of points) {
        const x = (p.x - aspect * 0.5) / scale,
          y = (p.y - 0.46) / scale
        const r = Math.hypot(x, y)
        if (r > 1.32) continue
        const vx = clamp(p.dx / scale, -0.2, 0.2),
          vy = clamp(p.dy / scale, -0.2, 0.2)
        const cx = x * N * 0.4 + N / 2,
          cy = y * N * 0.4 + N / 2,
          w = (0.15 + p.pressure * 0.12) * N * 0.4
        const load = (0.65 + p.pressure) * dt
        const dist = Math.hypot(vx, vy)
        sx += x * 0.03 + vx * 0.96
        sy += y * 0.03 + vy * 0.96
        for (let j = Math.max(1, Math.floor(cy - w * 2)); j < Math.min(N - 1, cy + w * 2); j++) {
          for (let i = Math.max(1, Math.floor(cx - w * 2)); i < Math.min(N - 1, cx + w * 2); i++) {
            const k = j * N + i,
              u = (i - cx) / w,
              v = (j - cy) / w,
              d = u * u + v * v
            const weight = Math.exp(-d)
            speed[k] += weight * (load * (d * 2 - 1) * 3.6 + 1.45 * (vx * u + vy * v))
            field[k * 4 + 2] = clamp(
              field[k * 4 + 2] - weight * (vx * 0.69 + v * dist * 0.3),
              -0.45,
              0.45,
            )
            field[k * 4 + 3] = clamp(
              field[k * 4 + 3] - weight * (vy * 0.69 - u * dist * 0.3),
              -0.45,
              0.45,
            )
          }
        }
        const force = load * (1 - mix) * Math.exp(-dist * 19)
        if (force > abrasion) {
          bx = x / Math.max(1, r / 0.88)
          by = y / Math.max(1, r / 0.88)
        }
        abrasion += force
      }
    wear = Math.max(0, wear + (abrasion > 0 ? abrasion : -dt * 1.8))
    if (wear > 1.05 && burst < 0) {
      burst = 0
      frame.impact = { force: 1, x: bx * scale + aspect * 0.5 }
      wear = 0
    }
    frame.strain = Math.min(1, wear)
    va += dt * (clamp(sx, -0.24, 0.24) * 120 - 125 * a - 7 * va)
    vb += dt * (clamp(sy, -0.24, 0.24) * 120 - 125 * b - 7 * vb)
    a = clamp(a + dt * va, -0.22, 0.22)
    b = clamp(b + dt * vb, -0.22, 0.22)
    const sub = Math.max(1, Math.ceil(dt * 160)),
      step = dt / sub
    const k = step * (74 + 18 * mix) ** 2,
      loss = Math.exp(-step * (5.6 - 1.6 * mix))
    for (let n = 0; n < sub; n++) {
      for (let j = N; j < N * N - N; j += N)
        for (let i = j + 1; i < j + N - 1; i++) {
          const lap = height[i - 1] + height[i + 1] + height[i - N] + height[i + N] - 4 * height[i]
          speed[i] = (speed[i] + k * lap - 16 * height[i] * step) * loss
        }
      for (let i = N + 1; i < N * N - N - 1; i++)
        height[i] = clamp(height[i] + step * speed[i], -0.095, 0.095)
    }
    const relax = Math.exp(-dt * (0.64 + mix * 1.32))
    for (let i = N + 1; i < N * N - N - 1; i++) {
      field[4 * i] = (height[i + 1] - height[i - 1]) * N * 0.2
      field[4 * i + 1] = (height[i + N] - height[i - N]) * N * 0.2
      field[4 * i + 2] *= relax
      field[4 * i + 3] *= relax
    }
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, N, N, gl.RGBA, gl.FLOAT, field)
    gl.uniform2f(stretch, a, b)
    gl.uniform4f(opening, bx, by, burst, wear)
  }
  return {
    update,
    reset,
    dispose() {
      gl.deleteTexture(tex)
    },
  }
}

export const shader = `
uniform highp sampler2D waves;
uniform vec2 stretch;
uniform vec4 opening;
float hash(vec2 p){
  vec3 p3=fract(p.xyx*vec3(.1031,.1030,.0973));
  p3+=dot(p3,p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
vec2 curl(vec2 q,vec2 o,float w,float spin){
  vec2 v=q-o;
  float a=spin*exp(-w*dot(v,v));
  return o+mat2(cos(a),sin(a),-sin(a),cos(a))*v;
}
float lamp(vec2 p,vec2 s,float fade){
  return 1.-smoothstep(1.-fade,1.+fade,length(p/s));
}
vec3 studio(vec3 r){
  vec2 p=r.xy;
  float a=p.y+.22*p.x;
  float white=lamp(vec2(p.x-.11,a+.78),vec2(.74,.048),.24)*smoothstep(-.15,.04,r.z);
  white+=lamp(vec2(p.x+.42,a+.655),vec2(.34,.013),.63)*smoothstep(-.15,.12,r.z);
  white+=lamp(vec2(p.x-.85,p.y-.2),vec2(.064,.66),.48)*smoothstep(-.5,.05,r.z);
  white+=lamp(vec2(p.x+.91,p.y+.2),vec2(.03,.5),.3)*smoothstep(-.25,.07,r.z);
  white+=.37*lamp(vec2(p.x-.27,a-.74),vec2(.63,.028),.4)*smoothstep(.4,.87,-r.z);
  return vec3(.17,.22,.35)*max(0.,-r.y)+vec3(1.,.96,.94)*white;
}
vec3 film(vec2 q,vec3 bg,bool mainCap,float size){
  float aa=1.3/(uRes.y*size*uZoom);
  vec4 field=vec4(0.);
  float burst=-1.;
  if(mainCap){
    field=texture(waves,.5+q*.4);
    q-=stretch*(.22+.59*dot(q,q));
    burst=opening.z;
    if(burst>.56){
      float grow=smoothstep(.56,1.4,burst);
      q/=(.0001+grow*(1.+.15*sin(grow*6.283)));
    }
  }
  float d=dot(q,q);
  if(d>1.+2.*aa)return bg;
  if (burst>=0.&&burst<=.56) {
    // As the front retracts, irregular beads collect on its outer edge.
    vec2 dir=q-opening.xy;
    float theta=atan(dir.y,dir.x);
    float ring=4.75*burst;
    float arc=theta*13.369+42.*burst;
    float radius=.002+.014*hash(vec2(floor(arc),2.));
    float edge=length(dir)-ring;
    vec2 bead=vec2((fract(arc)-.5)*ring*.0748,edge+radius*.36);
    float rho=length(bead)/radius;
    if(rho<1.)return mix(vec3(.78,.93,1.)*(.4+.6*rho)+.35*max(0.,-bead.y/radius),bg,smoothstep(.6,1.,rho));
    if(edge< -aa)return bg;
  }
  float z=sqrt(max(0.,1.-d));
  vec3 n=normalize(vec3(q+field.xy*.6,z));
  vec3 r=reflect(vec3(0,0,-1),n);
  vec2 v=mainCap?q+.65*field.zw:q*.53+size*18.;
  v=curl(v,vec2(-.43,.19),6.,3.45);
  v=curl(v,vec2(.31,-.23),8.4,-3.8);
  v=curl(v,vec2(.17,.57),18.,3.1);
  v=curl(v,vec2(-.37,-.55),24.,-2.8);
  float cloud=noise(v*3.4)+.32*noise(v*8.)+.074*noise(v*26.)+.024*noise(v*65.)+.007*noise(v*186.);
  float h=465.+145.*v.y+223.*(cloud-.68)+25.*sin(v.x*5.+v.y*7.);
  float contact=length(q-opening.xy);
  if(mainCap)h-=265.*opening.w*exp(-contact*contact*10.);
  // Round-trip optical path at the refracted angle. Near-normal
  // daylight samples span three broad wavelength bands.
  float path=2.*h*sqrt(.777+n.z*n.z);
  vec3 bands=.5-.5*cos(6.2831853*path/vec3(641.,537.,451.));
  vec3 spec=studio(r)+.26*studio(vec3(-r.xy,r.z));
  float rim=pow(1.-n.z,2.);
  float light=.52-.34*q.y+.27*q.x;
  vec3 tint=mat3(.88,.3,.4,.19,.66,.34,.15,.17,.77)*bands;
  tint*=tint;
  float line=pow(abs(n.y+.43*n.x),3.)+.28*pow(abs(n.x-.33*n.y),3.);
  vec3 color=bg*.58+.014*d+tint*(.082+.33*light*light+.47*rim+.51*line);
  color+=spec*(.26+tint*.55)+rim*vec3(.15,.23,.33);
  color+=vec3(.46,.66,.91)*exp(-36.*abs(z-.28))*(.16+.8*pow(abs(q.x+.18*q.y),5.));
  color+=vec3(.95,.98,1.)*pow(max(spec.r,0.),3.)*.34;
  color=mix(color,spec+.17*tint+vec3(.26,.15,.06)*(.6+r.y)+.4*rim,uMix*.84);
  color+=vec3(.65,.82,.94)*smoothstep(.993,1.,d);
  if(burst>=0.&&burst<=.56){
    float edge=contact-4.75*burst;
    color+=vec3(.92,.95,1.)*exp(-86.*abs(edge));
    color=mix(bg,color,smoothstep(-aa,aa,edge));
  }
  return mix(bg,color,1.-smoothstep(1.-aa,1.+aa,d));
}
vec3 material(vec2 p){
  vec2 q=p-vec2(uAspect*.5,.46);
  float s=min(.4,uAspect*.432);
  vec2 v=q/s;
  vec3 bg=vec3(.012,.013,.026)+vec3(.066,.084,.146)*exp(-1.5*dot(q+.31,q+.31));
  bg+=vec3(.1,.044,.092)*exp(-4.*dot(q-.34,q-.34));
  bg+=(hash(gl_FragCoord.xy)-.5)*.012;
  // Select a single surface before evaluating the optical model. This
  // avoids cloning its noise and lighting program for every satellite.
  vec3 cap=vec3(0.,0.,1.);
  if(v.x>.66){
    vec3 a=v.x>1.14?vec3(1.24,-.65,.059):vec3(.932,-.738,.183);
    if(distance(v,a.xy)<a.z+.02)cap=a;
  }else if(v.x<-.65){
    vec3 a=v.y>.677&&v.x>-.908?vec3(-.808,.76,.092):vec3(-1.036,.55,.162);
    if(distance(v,a.xy)<a.z+.02)cap=a;
  }
  return film((v-cap.xy)/cap.z,bg,cap.z>.9,s*cap.z);
}
`
