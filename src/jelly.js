// A soft amber confection. The contact surface propagates transverse waves;
// a separate set of damped modes models the bulk wobble and volume exchange.
const N = 76
const clamp = (x, k) => Math.min(k, Math.max(-k, x))

function inclusions() {
  const c = document.createElement('canvas')
  c.width = c.height = 1024
  const pen = c.getContext('2d')
  let seed = 17433
  function rand() {
    seed = (16807 * seed) % 2147483647
    return seed / 2147483647
  }
  for (let i = 0; i < 3050; i++) {
    const x = rand() * 1024,
      y = rand() * 1024,
      r = 0.4 + Math.pow(rand(), 9) * (i < 360 ? 8.5 : 3.2)
    const g = pen.createRadialGradient(x - r * 0.08, y - r * 0.12, 0.01, x, y, r)
    g.addColorStop(0, 'rgba(0,0,0,.35)')
    g.addColorStop(0.54, 'rgba(0,0,0,.46)')
    g.addColorStop(0.74, 'rgba(255,180,80,.92)')
    g.addColorStop(0.92, 'rgba(255,220,180,.72)')
    g.addColorStop(1, 'rgba(0,0,0,0)')
    pen.fillStyle = g
    pen.fillRect(x - r, y - r, 2 * r, 2 * r)
    pen.fillStyle = 'rgba(255,255,255,.97)'
    pen.beginPath()
    pen.arc(x - r * 0.39, y - r * 0.39, 0.24 * r, 0, Math.PI * 2)
    pen.fill()
  }
  return c
}

export function create(gl, program) {
  const heights = new Float32Array(N * N),
    velocities = heights.slice(),
    forces = heights.slice()
  const bytes = new Uint8Array(4 * N * N)
  const mode = gl.getUniformLocation(program, 'mode')
  const tex = []
  for (const [i, sampler] of ['strainMap', 'bubbles'].entries()) {
    const t = gl.createTexture()
    tex.push(t)
    gl.activeTexture(gl.TEXTURE1 + i)
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.uniform1i(gl.getUniformLocation(program, sampler), i + 1)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, i ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
    if (i) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, inclusions())
      gl.generateMipmap(gl.TEXTURE_2D)
    } else {
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, N, N)
      for (const prop of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
        gl.texParameteri(gl.TEXTURE_2D, prop, gl.CLAMP_TO_EDGE)
    }
  }
  let x = 0,
    y = 0,
    z = 0,
    vx = 0,
    vy = 0,
    vz = 0,
    contacts = new Map()
  function reset() {
    heights.fill(0)
    velocities.fill(0)
    contacts.clear()
    x = y = z = vx = vy = vz = 0
  }
  function update(frame) {
    const { aspect, points, mix, dt } = frame
    const scale = Math.min(1, aspect * 1.04)
    const c = new Map()
    let tx = 0,
      ty = 0,
      tz = 0
    forces.fill(0)
    for (const p of points) {
      const grip = contacts.get(p.id) || { x: p.x, y: p.y }
      c.set(p.id, grip)
      let u = (p.x - aspect * 0.5) / scale,
        v = (p.y - 0.45) / scale
      const d = Math.max(1, Math.hypot(u, v * 1.25) / 0.34)
      u /= d
      v /= d
      const strength = (0.65 + p.pressure * 0.65) * (1 - 0.64 * mix)
      const target = strength * (0.79 + 0.21 * Math.min(1, p.age * 2))
      if (!contacts.has(p.id)) {
        vz = Math.min(2, vz + target * 1.1)
        frame.impact = { force: target * 0.6, x: p.x }
      }
      tx += (clamp((p.x - grip.x) / scale, 0.22) * 0.75 + u * 0.1) * strength
      ty += (clamp((p.y - grip.y) / scale, 0.15) * 0.53 + v * 0.09) * strength
      tz += target * 0.12
      const cx = (u / 1.4 + 0.5) * N - 0.5,
        cy = (v / 1.4 + 0.5) * N - 0.5
      for (let j = Math.max(1, Math.floor(cy - 14)); j <= Math.min(N - 2, cy + 14); j++)
        for (let i = Math.max(1, Math.floor(cx - 14)); i <= Math.min(N - 2, cx + 14); i++) {
          const r = ((i - cx) ** 2 + (j - cy) ** 2) / 22
          forces[j * N + i] += target * Math.exp(-r) * (1 - r * 0.72)
        }
    }
    contacts = c
    const sub = Math.max(1, Math.ceil(dt * 175)),
      t = dt / sub
    const wave = 39 + mix * 39,
      waveLoss = Math.exp(-t * (7.5 - 2.5 * mix))
    const k = 182 + 450 * mix,
      damp = 6.5 - 1.6 * mix
    for (let s = 0; s < sub; s++) {
      vx += t * (k * (clamp(tx, 0.17) - x) - damp * vx)
      vy += t * (k * 0.86 * (clamp(ty, 0.11) - y) - damp * vy)
      vz += t * (k * 1.5 * (clamp(tz, 0.21) - z) - damp * vz)
      x += vx * t
      y += vy * t
      z += vz * t
      for (let i = N + 1; i < N * (N - 1) - 1; i++) {
        let h = heights[i]
        let lap = heights[i - 1] + heights[i + 1] + heights[i - N] + heights[i + N] - 4 * h
        velocities[i] = waveLoss * (velocities[i] + t * (lap * wave * wave - 195 * h + 43 * forces[i]))
      }
      for (let j = 1; j < N - 1; j++)
        for (let i = j * N + 1; i < j * N + N - 1; i++)
          heights[i] = clamp(heights[i] + t * velocities[i], 0.16)
    }
    for (let i = 0; i < N * N; i++) {
      const h = heights[i]
      bytes[i * 4] = 128 + Math.round(clamp(h * 782, 127))
      bytes[i * 4 + 1] =
        128 + Math.round(clamp(((heights[i + 1] || 0) - (heights[i - 1] || 0)) * 1520, 127))
      bytes[i * 4 + 2] =
        128 + Math.round(clamp(((heights[i + N] || 0) - (heights[i - N] || 0)) * 1520, 127))
      bytes[i * 4 + 3] = 255
    }
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, tex[0])
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, N, N, gl.RGBA, gl.UNSIGNED_BYTE, bytes)
    gl.uniform4f(mode, x, y, z, scale)
    frame.strain = Math.min(1, 4 * Math.hypot(x, y, z))
  }
  return {
    update,
    reset,
    dispose() {
      for (const t of tex) gl.deleteTexture(t)
    },
  }
}

export const shader = `
uniform sampler2D strainMap, bubbles;
uniform vec4 mode;
float bell(float x,float h){return exp(-x*x*h);}
float strip(float x,float h){
 float w=1.+min(11.,fwidth(x)*sqrt(h)*.54);
 return exp(-x*x*h/(w*w))/sqrt(w);
}
float block(float q,float a,float b,float r){
 return smoothstep(a-r,a+r,q)*(1.-smoothstep(b-r,b+r,q));
}
vec3 studio(vec3 d){
 vec3 warm=vec3(1.,.92,.81);
 float x=d.x+.14*d.y, y=d.y-.09*d.z;
 float soft = .5+.5*d.y;
 vec3 c=vec3(.125,.074,.05)*soft;
 c+=warm*.56*block(x,-.86,-.23,.09)*smoothstep(.22,.75,y);
 c+=warm*1.05*block(x,-.91,-.36,.012)*block(y,.38,.475,.025);
 c+=vec3(.95,.94,1.)*.82*block(y,.67,.78,.008)*smoothstep(-.1,.32,x);
 c+=warm*1.5*block(x,.28,.318,.012)*block(y,-.15,.72,.02)*smoothstep(.1,.2,d.z);
 c+=warm*.77*block(x,-.67,-.51,.02)*block(y,-.25,.28,.035)*smoothstep(.1,.2,d.z);
 c+=warm*.72*bell(d.z+.42,3200.)*smoothstep(.18,.55,y);
 c+=warm*.55*bell(y-.014,1700.)*smoothstep(.14,.72,-d.z);
 c+=vec3(.68,.22,.025)*smoothstep(.15,.95,-y);
 return c;
}
float roundBox(vec3 a,vec3 halfSize,float r){
  vec3 q=abs(a)-halfSize+r;
  return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r;
}
vec3 normalBox(vec3 a,vec3 halfSize,float r){
  return normalize(sign(a)*max(abs(a)-halfSize+r,.00001));
}
vec3 rearHit(vec3 a,vec3 d,vec3 b){
  vec3 t = (sign(d)*b-a)/(d+1.e-7);
  return a+d*max(.0,min(t.x,min(t.y,t.z)));
}
float noise(vec2 p){
 vec3 q=fract(p.xyx*.1031);
 q+=dot(q,q.yzx+33.33);
 return fract((q.x+q.y)*q.z);
}
vec3 material(vec2 p){
 vec2 s=(p-vec2(.5*uAspect,.45))/mode.w;
 vec3 map=(texture(strainMap,s/1.4+.5).rgb*255.-128.);
 float press=map.r/782.;
 vec2 tilt=map.gb/56.;
 float squash=mode.z;
 vec3 b=vec3(.337,.232,.302)*vec3(1.+.48*squash,1.-squash,1.+.52*squash);
 float r=.078-.034*uMix;
 vec2 q=vec2(s.x,-s.y);
 float altitude=.41-.38*mode.y;
 float spin=.57+.36*mode.x;
 float ca=cos(altitude),sa=sin(altitude),cs=cos(spin),ss=sin(spin);
 mat3 rot=mat3(cs,-ss*sa,ss*ca,0.,ca,sa,-ss,-cs*sa,cs*ca);
 mat3 inv=transpose(rot);
 vec2 floorP=vec2(q.x-.24*mode.x,(q.y+.222)/.432);
 vec2 foot=mat2(cs,-ss,ss,cs)*floorP;
 float d=length(max(abs(foot)-vec2(.25,.196),0.))-.084;
 float occlusion=1.-smoothstep(-.085,.14,d);
 vec2 glow=q-vec2(.30,-.32);
 float light=exp(-3.7*glow.x*glow.x-27.*glow.y*glow.y);
 float streaks=cos(18.*q.x+36.*q.y+.6*sin(q.x*64.))+.36*sin(75.*q.x+68.*q.y);
 float caustic = bell(d-.094-.068*streaks,110.)+.58*bell(d-.18,540.);
 vec3 bg=vec3(.044,.016,.024)+vec3(.21,.062,.025)*exp(-dot(q+vec2(.43,-.14),q+vec2(.43,-.14))*2.3);
 bg+=vec3(1.,.39,.045)*light*(.3+.47*caustic)*(.72+.24*streaks+.11*sin(28.*q.x));
 bg*=1.-.88*occlusion;
 bg+=vec3(.025*(noise(floor(s*1450.))-.5));
 vec2 uv=q-vec2(.065,-.22)*squash-vec2(mode.x,-mode.y)*clamp(.65+q.y*1.5,.1,1.4);
 uv*=1.+1.8*press;
 uv+=.003*sin(28.*uv.yx+sin(uv.xy*13.))+.006*sin(uv*14.);
 vec3 ro=inv*vec3(0.,0.,3.6);
 vec3 rd=inv*normalize(vec3(uv,-3.6));
 vec3 t0=(-sign(rd)*b-ro)/(rd+1.e-7);
 float t=max(t0.x,max(t0.y,t0.z));
 vec3 hit=ro+rd*t;
 float gap=roundBox(hit,b,r);
 if(gap>.146)return bg;
 for(int i=0;i<7;i++){
   if(gap<.00016)break;
   hit+=rd*gap;
   gap=roundBox(hit,b,r);
 }
 float aa=1./(uRes.y*uZoom*mode.w);
 float mask=1.-smoothstep(.0003,.0003+aa*1.15,gap);
 if(mask<.001)return bg;
 vec3 n=normalBox(hit,b,r);
 vec3 inner=hit/b;
 vec3 ripple=vec3(.018*cos(hit.y*32.+sin(hit.z*21.)),.022*sin(hit.x*29.+hit.z*22.),.021*sin(hit.x*44.+hit.y*49.));
 n=normalize(n+inner*.12+ripple+inv*vec3(tilt.x,-tilt.y,.0));
 float facing=clamp(dot(-rd,n),0.,1.);
 float fresnel=.045+.955*pow(1.-facing,4.);
 vec3 ray=refract(rd,n,.72);
 vec3 exitP=rearHit(hit,ray,b);
 vec3 exitN=normalBox(exitP,b,r);
 vec3 bounce=reflect(ray,exitN);
 vec3 outRay=refract(ray,-exitN,1.39);
 vec3 rear=rearHit(exitP,bounce,b);
 float dist=length(exitP-hit);
 float tir=1.-min(1.,dot(outRay,outRay));
 vec3 lamp=studio(rot*mix(outRay,bounce,tir));
 vec3 trans=exp(-vec3(1.95,5.8,11.)*dist);
 float y=inner.y;
 float glint=pow(max(0.,dot(rot*bounce,normalize(vec3(-.72,.55,.4)))),12.);
 float inside=.35+.82*smoothstep(-1.,.65,-exitP.x/b.x)+.74*glint;
 float rim=pow(1.-facing,1.8);
 vec3 c=trans*inside*vec3(1.06,.96,.74);
 c+=vec3(.19,.036,.012)*(.65+.42*y+.27*sin(13.*hit.z));
 c+=vec3(.98,.39,.036)*.39*rim+lamp*vec3(.51,.36,.19);
 c+=vec3(.83,.53,.18)*bell(abs(rear.y)-b.y+.062,510.)*.32;
 vec3 scattered=normalize(normalBox(rear,b,r)+rear*.15);
 vec3 edge=rot*reflect(bounce,scattered);
 c+=studio(edge)*vec3(.86,.34,.09)*(.68-.57*dist);
 float heel=1.-smoothstep(.04,.17,abs(hit.y+b.y));
 c+=vec3(.85,.24,.01)*heel*bell(abs(uv.x-.11),14.);
 c*=1.-.45*smoothstep(.44,.74,dist);
 vec2 dust=uv+vec2(-.15,.17)*press+ray.xy*.036;
 vec4 coarse=texture(bubbles,dust*.82+.26);
 vec4 fine=texture(bubbles,dust*1.8+ray.xy*.16+.3);
 c=mix(c,coarse.rgb,.76*coarse.a);
 c=mix(c,fine.rgb,.38*fine.a);
 c=mix(c,vec3(.85,.76,.73)*(.34+.72*trans.x)+lamp*.34,rim*.25*uMix);
 vec3 direction=rot*reflect(rd,n);
 vec3 spec=studio(direction);
 spec+=vec3(1.20)*strip(direction.y-.575-.15*direction.x,2900.)*smoothstep(-.42,.02,direction.z);
 spec+=vec3(1.32)*strip(direction.x+.48+.09*direction.y,5000.)*smoothstep(.2,.65,direction.z);
 spec+=vec3(.95)*block(direction.x,-.785,-.61,.018)*block(direction.y,.11,.37,.025);
 spec+=vec3(.65)*block(direction.x,.57,.71,.02)*block(direction.y,.33,.44,.006);
 c=mix(c,vec3(.69,.83,.91)*(trans.r*.73+.12)+lamp*.31+vec3(.16,.13,.14),uMix*.68);
 c+=spec*(.45+fresnel*.72);
 c+=vec3(1.,.9,.81)*.6*fresnel;
 return mix(bg,c,mask);
}
`
