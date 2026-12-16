// A mass is a little lens of liquid. Neighbouring lenses exchange momentum
// and pull together until their neck snaps. No fixed mesh connectivity.
const drops = [
  [-0.111, 0.429, 0.223],
  [0.114, 0.54, 0.163],
  [0.208, 0.327, 0.15],
  [0.409, 0.22, 0.113],
  [-0.268, 0.629, 0.139],
  [-0.426, 0.723, 0.098],
  [0.161, 0.751, 0.071],
  [0.318, 0.617, 0.078],
  [-0.418, 0.319, 0.069],
  [-0.547, 0.393, 0.028],
  [-0.464, 0.421, 0.013],
  [0.559, 0.491, 0.069],
  [0.487, 0.421, 0.029],
  [0.53, 0.636, 0.014],
  [0.291, 0.813, 0.027],
  [0.339, 0.804, 0.013],
  [-0.381, 0.196, 0.018],
  [0.075, 0.133, 0.035],
  [-0.591, 0.254, 0.012],
  [-0.118, 0.797, 0.032],
]
const count = drops.length
export function create(gl, program) {
  let bodies,
    aspect,
    magneticX,
    magneticY,
    field = 0
  const uniform = gl.getUniformLocation(program, 'bead[0]')
  const axes = gl.getUniformLocation(program, 'strain[0]')
  const magnet = gl.getUniformLocation(program, 'magnet')
  const buffer = new Float32Array(count * 4),
    shape = new Float32Array(count * 3)
  const grips = new Map()
  function reset() {
    grips.clear()
    if (!aspect) return
    const s = Math.min(1, aspect * 0.99)
    field = 0
    magneticX = aspect * 0.5
    magneticY = 0.5
    bodies = drops.map(([dx, y, radius], i) => ({
      x: aspect * 0.5 + dx * s * (0.86 + 0.07 * s),
      y: 0.47 + (y - 0.47) * (0.48 + 0.52 * s),
      r: radius * s,
      vx: 0,
      vy: 0,
      a: Math.sin(i * 9) * 0.08,
      b: Math.cos(i * 9) * 0.1,
      da: 0,
      db: 0,
    }))
  }
  let impact
  function strike(speed, x, r) {
    const force = Math.min(1, (speed - 0.24) * 0.54 * Math.min(1, r * 12))
    if (force > (impact?.force || 0)) impact = { force, x }
  }
  function solve(dt, points, mix) {
    for (let i = 0; i < count; i++) {
      const m = bodies[i]
      for (let j = i + 1; j < count; j++) {
        const n = bodies[j]
        const dx = n.x - m.x,
          dy = n.y - m.y,
          size = m.r + n.r
        if (Math.abs(dx) > size * 1.4 || Math.abs(dy) > size * 1.4) continue
        const len = Math.hypot(dx, dy) + 0.00001,
          q = len / size
        if (q > 1.06) continue
        const neck = Math.min(1, (1.06 - q) * 6.5)
        const speed = ((n.vx - m.vx) * dx + (n.vy - m.vy) * dy) / len
        if (q < 1 && len - speed * dt >= size) strike(-speed, 0.5 * (n.x + m.x), Math.min(m.r, n.r))
        const impulse =
          ((size * (q - 0.823 + 0.1 * mix) * (q < 0.82 ? 142 : 72) + speed * 8) * dt * neck) / len
        const ax = dx * impulse,
          ay = dy * impulse
        m.vx += (ax * n.r) / size
        m.vy += (ay * n.r) / size
        n.vx -= (ax * m.r) / size
        n.vy -= (ay * m.r) / size
      }
    }
    const damping = Math.exp(-(3.7 + mix * 1.6) * dt)
    for (const m of bodies) {
      for (const p of points) {
        const dx = p.x - m.x,
          dy = p.y - m.y
        const d2 = dx * dx + dy * dy
        const strength = Math.exp(-d2 / (0.034 + 0.066 * mix + m.r * m.r))
        const grab = grips.get(p.id)
        if (grab?.body === m) {
          const slip = Math.exp(-5 * p.age)
          m.vx += dt * ((dx - grab.dx * slip) * 255 - 16 * m.vx)
          m.vy += dt * ((dy - grab.dy * slip) * 255 - 16 * m.vy)
        } else {
          const k = strength * (27 + 115 * mix) * (0.7 + 0.6 * (p.pressure ?? 0.5))
          m.vx += dt * dx * k
          m.vy += dt * dy * k
        }
      }
      m.vx = Math.max(-3, Math.min(3, m.vx * damping))
      m.vy = Math.max(-3, Math.min(3, m.vy * damping))
      m.x += m.vx * dt
      m.y += m.vy * dt
      const margin = m.r * 0.94
      if (m.x < margin || m.x > aspect - margin) {
        m.x = Math.max(margin, Math.min(aspect - margin, m.x))
        strike(Math.abs(m.vx), m.x, m.r)
        m.vx *= -0.46
      }
      if (m.y < margin || m.y > 1 - margin) {
        m.y = Math.max(margin, Math.min(1 - margin, m.y))
        strike(Math.abs(m.vy), m.x, m.r)
        m.vy *= -0.46
      }
      // Two damped quadrupole modes. Under strain one axis extends while
      // the perpendicular axis contracts.
      const stretch = 0.44 / (1 + m.vx * m.vx + m.vy * m.vy)
      m.da += dt * (224 * ((m.vy * m.vy - m.vx * m.vx) * stretch - m.a) - 6.4 * m.da)
      m.db += dt * (224 * (-2 * m.vx * m.vy * stretch - m.b) - 6.4 * m.db)
      m.a += m.da * dt
      m.b += m.db * dt
    }
  }
  return {
    reset,
    dispose() {
      grips.clear()
    },
    update(frame) {
      if (aspect !== frame.aspect) {
        if (bodies && Math.abs(aspect - frame.aspect) < 0.13) {
          for (const m of bodies) m.x *= frame.aspect / aspect
          aspect = frame.aspect
        } else {
          aspect = frame.aspect
          reset()
        }
      }
      const { dt, points, mix } = frame
      for (const id of grips.keys()) if (!points.some((p) => p.id === id)) grips.delete(id)
      for (const p of points)
        if (!grips.has(p.id)) {
          let best = Infinity,
            body
          for (const m of bodies) {
            const distance = Math.hypot(p.x - m.x, p.y - m.y) - m.r * 0.68
            if (distance < best) {
              body = m
              best = distance
            }
          }
          grips.set(p.id, { body, dx: p.x - body.x, dy: p.y - body.y })
        }
      if (points[0]) {
        magneticX += (points[0].x - magneticX) * (1 - Math.exp(-dt * 12))
        magneticY += (points[0].y - magneticY) * (1 - Math.exp(-dt * 12))
      }
      field += ((points.length ? 1 : 0) - field) * (1 - Math.exp(-dt * 6))
      impact = null
      const steps = Math.max(1, Math.ceil(dt * 100))
      for (let i = 0; i < steps; i++) solve(dt / steps, points, mix)
      if (impact) frame.impact = impact
      bodies.forEach((m, i) => {
        const j = 4 * i
        buffer[j] = m.x
        buffer[j + 1] = m.y
        buffer[j + 2] = m.r
        buffer[j + 3] = 1 / (m.r * m.r)
        const scale = 1 / Math.max(1, Math.hypot(m.a, m.b) * 1.45)
        shape[3 * i] = m.a * scale + 0.088 * Math.cos(i * 4.8)
        shape[3 * i + 1] = m.b * scale + 0.12 * Math.sin(i * 4.8)
        // A small bead disappears as its centre submerges in a larger one.
        let visible = 1
        for (const n of bodies)
          if (n.r > m.r * 1.15) {
            const d = Math.hypot(m.x - n.x, m.y - n.y)
            const ratio = Math.min(1, (n.r / m.r - 1.15) * 0.93)
            const hidden = Math.min(1, Math.max(0, (n.r + m.r - d) / m.r))
            visible *= 1 - ratio * hidden * hidden * (3 - 2 * hidden)
          }
        shape[3 * i + 2] = visible
      })
      gl.uniform4fv(uniform, buffer)
      gl.uniform3fv(axes, shape)
      gl.uniform3f(magnet, magneticX, magneticY, field)
    },
  }
}

export const shader = `
uniform vec4 bead[${count}];
uniform vec3 strain[${count}];
uniform vec3 magnet;

float slit(float d,float center,float width,float feather) {
  return 1.-smoothstep(width,width+feather,abs(d-center));
}
// A curved sweep, two large diffusers and several strip lights.
vec3 studio(vec3 r){
  float h = -r.y + .17*r.x + .13*r.z - .14*r.z*r.x;
  float w = r.x - .12*r.y;
  h+=.065*r.x*r.x+.093*r.x*r.z*r.z;
  vec3 cool=vec3(.81,.885,1.);
  vec3 warm=vec3(1.,.90,.78);
  vec3 light=vec3(.014,.019,.029);
  light+=cool*(.57-.32*w)*smoothstep(.12,.95,h);
  light+=cool*.54*slit(h,.47,.02,.30)*smoothstep(-.78,.24,r.z);
  light+=vec3(.73)*slit(h,.36,.024,.055)*smoothstep(-.75,-.62,r.z);
  light+=cool*.8*slit(h,.19,.002,.018);
  light+=warm*.94*slit(h,.60,.007,.018)*smoothstep(.3,.6,w);
  light+=warm*.88*slit(w+.25*r.z,-.89,.025,.054)*smoothstep(-.49,-.21,h);
  light+=cool*.65*slit(w-.28*r.z,.74,.009,.09)*smoothstep(-.81,-.56,h);
  light+=cool*.68*slit(h,-.59,.036,.34)*(.73-.55*r.x);
  light+=warm*.84*slit(h,-.72,.01,.093)*smoothstep(-.26,.19,r.z);
  light+=cool*.41*slit(h,-.92,.03,.26);
  light+=warm*.31*slit(h,-.12,.012,.15)*smoothstep(-.35,.95,w);
  light+=warm*.46*slit(h+.04*w,.205,.019,.09)*smoothstep(-.46,.49,w);
  light+=cool*.82*slit(w+.15*h,.91,.022,.07);
  light+=warm*.29*slit(h+.13*w,-.84,.035,.054)*smoothstep(-.3,.2,w);
  light+=vec3(.6)*slit(h-.15*w,-.9,.003,.015);
  light+=vec3(.36)*slit(h-.27*w,-.29,.004,.039)*smoothstep(.22,.54,-r.z);
  light*=1.-.35*slit(h+.09*w,.87,.03,.16);
  return light;
}
vec3 material(vec2 p){
  vec2 center=vec2(uAspect*.5,.5);
  vec2 q=p-center;
  float dist=8.;
  // Cubic compact-support field with analytic slope and curvature radius.
  float f=0., radius=0.;
  vec2 g=vec2(0.);
  for(int i=0;i<${count};++i) {
    vec4 b=bead[i];
    vec2 d=p-b.xy;
    vec2 axis=strain[i].xy;
    vec2 n=d+mat2(axis.x,axis.y,axis.y,-axis.x)*d;
    float dr=dot(d,n);
    float a=max(0.,1.75-.75*dr*b.w);
    float weight=a*a*strain[i].z;
    float mass=weight*a;
    f+=mass;
    g+=weight*b.w*n;
    radius+=mass*b.z;
    dist=min(dist,sqrt(dr)-b.z);
  }
  float key=exp(-dot(q+vec2(.27,.41),q+vec2(.27,.41))*3.);
  vec3 bg=vec3(.045,.055,.071)+key*vec3(.21,.213,.223);
  bg*=.30+.70*smoothstep(-.015,.061,dist);
  float aa=1.45/uRes.y/uZoom;
  float coverage=smoothstep(-aa,aa,(f-1.)*max(.01,radius/max(f,.001))*.223);
  if(f<.12)return bg;
  float root=pow(f,1./3.);
  float z=sqrt(max(.00001,(root-1.)/.75));
  vec2 gradient=(radius/f)*g/(root*root);
  float slope=1.;
  vec2 rel=p-magnet.xy;
  if(uMix>.001){
    float reach=exp(-dot(rel,rel)*19.)*magnet.z;
    vec2 cell=(q-.2*reach*rel)*86.;
    vec2 axis=vec2(.5,.8660254);
    vec3 phase=vec3(cell.x,dot(cell,axis),dot(cell,vec2(-.5,axis.y)));
    float sum=(dot(cos(phase),vec3(1.))+3.)/6.;
    vec3 s=sin(phase);
    vec2 v=vec2(s.x+.5*(s.y-s.z),axis.y*(s.y+s.z));
    gradient+=uMix*(1.08+reach)*sum*sum*v*z;
    slope+=uMix*.28;
  }
  gradient+=.08*z*vec2(sin(q.y*23.+q.x*9.),cos(q.x*26.-q.y*12.));
  vec3 N=normalize(vec3(gradient,z*slope));
  vec3 V=normalize(vec3(-q*.48,1.));
  float nv=clamp(dot(V,N),0.,1.);
  vec3 r=reflect(-V,N);
  vec3 c=studio(r);
  float trim=smoothstep(.0,.065,nv);
  c*=mix(.25,1.,trim);
  c*=1.-.43*uMix;
  c+=vec3(.78,.85,.95)*pow(1.-nv,4.)*.64;
  c*=.77+.23*smoothstep(.015,.21,z);
  return mix(bg,c,coverage);
}
`
