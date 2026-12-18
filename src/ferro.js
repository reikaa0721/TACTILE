// Cross sections of a hexagonal magnetic domain. Its rim is shared with
// adjacent domains. The curved profile approaches the common bath tangentially.
const pitch = 0.274
const step = Math.sqrt(0.75)
const sides = 24,
  rings = 18

export const vertex = `#version 300 es
precision highp float;
uniform float uAspect,uZoom,uMix,horizon;
uniform vec2 uFocus;
layout(location=0) in vec4 section;
layout(location=1) in vec4 state;
layout(location=2) in vec3 tilt;
out vec3 slope;
out vec3 pos;
out vec3 profile;
out vec4 local;
void main(){
  if(gl_InstanceID==0 && horizon>0.){
    gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,.99,1.);
    profile=vec3(-1.);slope=pos=vec3(0.);return;
  }
  float t=section.z;
  vec2 side=section.xy;
  vec2 dir=normalize(side);
  // A rounded tip above an increasingly concave skirt. At high wax
  // concentration surface tension blunts the peaks and widens their bases.
  float cap=.035+.21*uMix;
  float arc=sqrt(t*t+cap*cap);
  float inv=1./(sqrt(1.+cap*cap)-cap);
  float root=max(.0,1.-(arc-cap)*inv);
  float e=mix(1.86,1.24,uMix);
  float grad=pow(root,e-1.);
  float h=root*grad;
  float dz=e*grad*t*inv/arc*state.z;
  float r=length(side);
  vec2 path=mix(dir*.5,side,t);
  vec2 tangent=dir*(.5+2.*t*(r-.5));
  vec2 offset=tilt.xy;
  vec2 xy=state.xy+state.w*(path*t+offset*h);
  float z=h*state.z*state.w;
  float plate=.023*cos(xy.x*8.+xy.y*4.)+.009*sin(xy.y*11.-xy.x*7.);
  vec2 base=.023*sin(xy.x*8.+xy.y*4.)*vec2(8.,4.)-.009*cos(xy.y*11.-xy.x*7.)*vec2(-7.,11.);
  float ny=dot(dir,tangent-offset*dz);
  slope=vec3(dir*dz+base*ny,ny);
  pos=vec3(xy,z+plate);
  profile=vec3(h,state.z,tilt.z);local=vec4(path*t,tilt.xy);
  vec2 screen=vec2(.5+xy.x/uAspect,.609+.462*xy.y-.887*pos.z);
  vec2 clip=uFocus+(screen-uFocus)*uZoom;
  gl_Position=vec4(clip*vec2(2.,-2.)+vec2(-1.,1.),-.29*(.887*xy.y+.462*pos.z),1.);
}`
export const shader = `
in vec3 slope;
in vec3 pos;
in vec3 profile;
in vec4 local;
float sq(float x){return x*x;}
float soft(float x,float w,float b){return 1.-smoothstep(w,w+b,abs(x));}
vec3 studio(vec3 r,float def){
 vec3 blue=vec3(.69,.805,1.), ivory=vec3(1.,.898,.744);
 vec3 sky=vec3(.016,.017,.023);
 float h=r.z+.16*r.x-.08*r.y*r.y;
 float f=r.x-.24*r.y+.15*r.z;
 float key=smoothstep(.0,.65,-r.y);
 float top=smoothstep(-.31,.22,r.z);
 float side=smoothstep(.14,.52,r.y);
 sky+=blue*.43*key*smoothstep(.19,.86,h);
 sky+=blue*.68*soft(h-.28,.005,.065+def)*key;
 sky+=ivory*1.36*soft(h-.11,.004,.032+def)*key;
 sky+=blue*.17*soft(h-.44,.01,.31)*key;
 sky+=blue*.15*soft(h-.08,.012,.5)*side;
 sky+=blue*.41*soft(f+.77,.05,.19+def)*top;
 sky+=blue*.74*soft(f+.72,.008,.037+def)*top;
 sky+=ivory*1.1*soft(f-.43,.008,.047+def)*top*side;
 sky+=ivory*.48*soft(f-.21,.008,.053+def)*top*side;
 sky+=blue*.42*soft(f+.24,.002,.017+def)*smoothstep(.06,.49,r.z)*side;
 sky+=ivory*.28*soft(f-.31,.014,.16+def)*top*side;
 sky+=blue*.34*soft(h-.04,.025,.16+def)*smoothstep(.53,1.,-r.x);
 sky+=ivory*.89*soft(h-.17,.006,.041+def)*smoothstep(.7,.93,r.x);
 sky+=blue*.11*soft(h+.44,.01,.14+def);
 return sky;
}
vec3 material(vec2 p){
 float mist=.42+.58*exp(-sq((p.x-.57*uAspect)*1.7));
 vec3 bg=vec3(.052,.063,.094)+mist*vec3(.21,.25,.28)*exp(-sq((p.y-.28)*4.));
 if(profile.x<0.)return bg;
 float y=pos.y;
 float h=profile.x;
 float def=min(.25,.22*sq(y-.09));
 vec2 a=local.xy;
 float f=length(a);

 float radial=max(.0,1.-f*1.92);
 vec2 J=.023*sin(pos.x*8.+pos.y*4.)*vec2(8.,4.)-.009*cos(pos.y*11.-pos.x*7.)*vec2(-7.,11.);
 float cap=.018+.087*uMix;
 float g=profile.y*(3.76-1.22*uMix)*pow(radial,.83-.41*uMix)/sqrt(f*f+cap*cap);
 vec2 b=a*g;
 vec3 m=vec3(b+J*(1.-dot(b,local.zw)),1.-dot(b,local.zw));
 vec3 n=normalize(mix(m,slope,smoothstep(.33,.49,f)*.54));
 vec3 v=normalize(vec3(-.18*pos.x,.887-.10*y,.462));
 vec3 r=reflect(-v,n);
 float fres=pow(1.-clamp(dot(n,v),.0,1.),4.);
 float lift=smoothstep(-.1,.68,h);
 vec3 col=studio(r,def)*(.67+.33*smoothstep(.0,.28,dot(n,v)));
 float ao=.54+.46*smoothstep(.0,.43,h);
 col*=ao*(.89+fres*.56)*(.38+.62*smoothstep(.0,.1,h));
 col+=vec3(.19,.24,.3)*fres*.73;
 col+=vec3(.027,.036,.049)*lift;
 col=mix(col,vec3(.21,.102,.04)*(.42+lift)*(.34+.74*n.z)+col*vec3(1.29,.93,.65),uMix);
 col=mix(col,bg,soft(y+1.15,.0,1.0)*.62);
 return mix(bg,col,smoothstep(-1.03,-.66,y));
}
`

export function create(gl, program) {
  const data = [],
    indices = []
  for (let i = 0; i <= rings; i++)
    for (let a = 0; a < sides; a++) {
      const a0 = ((Math.floor(a / 4) - 0.5) * Math.PI) / 3 + 0.18,
        a1 = a0 + Math.PI / 3
      const q = (a % 4) / 4,
        r = i / rings,
        t = r ** 1.82
      const x = ((1 - q) * Math.cos(a0) + q * Math.cos(a1)) / Math.sqrt(3)
      const y = ((1 - q) * Math.sin(a0) + q * Math.sin(a1)) / Math.sqrt(3)
      data.push(x, y, t, 0)
      if (!i) continue
      const j = i * sides + a,
        k = i * sides + ((a + 1) % sides)
      indices.push(j - sides, j, k, k, k - sides, j - sides)
    }
  // Reuse every other row and column of the same mesh when resolution drops.
  const detailed = indices.length
  for (let i = 2; i <= rings; i += 2)
    for (let a = 0; a < sides; a += 2) {
      const j = i * sides + a,
        k = i * sides + ((a + 2) % sides)
      indices.push(j - 2 * sides, j, k, k, k - 2 * sides, j - 2 * sides)
    }
  const buffers = []
  function buffer(target, data) {
    const b = gl.createBuffer()
    buffers.push(b)
    gl.bindBuffer(target, b)
    gl.bufferData(target, data, gl.STATIC_DRAW)
    return b
  }
  const array = gl.ARRAY_BUFFER
  buffer(array, new Float32Array(data))
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0)
  buffer(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices))
  const instance = buffer(array, 0)
  for (const k of [1, 2]) {
    gl.enableVertexAttribArray(k)
    gl.vertexAttribPointer(k, 5 - k, gl.FLOAT, false, 28, (k - 1) * 16)
    gl.vertexAttribDivisor(k, 1)
  }
  const post = lens(gl, program)
  const horizon = gl.getUniformLocation(program, 'horizon')
  let focus = 0.11,
    zoom = 1,
    visible = 1
  let aspect = 0,
    cells = [],
    values,
    fade = 0,
    spacing
  function reset() {
    if (!aspect) return
    cells = []
    fade = 0
    focus = 0.11
    spacing = pitch * Math.max(0.68, Math.min(1, aspect * 1.23))
    const field = new Map()
    for (let b = -15; b <= 15; b++)
      for (let a = -20; a <= 20; a++) {
        const x = (a + b * 0.5) * spacing,
          y = b * step * spacing
        const X = x * Math.cos(0.18) - y * Math.sin(0.18)
        const Y = x * Math.sin(0.18) + y * Math.cos(0.18)
        if (Math.abs(X) > aspect * 0.5 + spacing * 0.64 || Y < -1.13 || Y > 1.82) continue
        const noise = Math.sin(a * 18 + b * 7.12)
        const base = 0.049 + 1.32 * Math.exp(-((X + 0.07 + Y * 0.56) ** 2 * 1.6 + Y * Y * 2.9))
        const strength = base * (0.89 + 0.16 * noise + 0.09 * Math.cos(2 * a - b))
        const ax = 0.075 * Math.sin(Y * 7 + X * 6) + noise * 0.032
        const ay = 0.078 * Math.cos(X * 6 + Y * 5)
        const cell = {
          x: X,
          y: Y,
          ax,
          ay,
          base: strength,
          h: strength,
          v: 0,
          u: ax,
          w: ay,
          noise,
          adj: [],
          a,
          b,
        }
        cells.push(cell)
        field.set(a + 100 * b, cell)
      }
    // Draw front to back so occluded spikes fail the early depth test.
    cells.sort((a, b) => b.y - a.y)
    for (let d of cells)
      for (let off of [1, -1, 100, -100, 99, -99]) {
        const n = field.get(d.a + 100 * d.b + off)
        if (n) d.adj.push(n)
      }
    values = new Float32Array(cells.length * 7)
  }
  return {
    reset,
    update(frame) {
      if (aspect !== frame.aspect) {
        aspect = frame.aspect
        reset()
      }
      const { points, dt, mix } = frame
      zoom = frame.zoom
      const z = points.length ? (points[0].y - 0.437) * 1.92 + 0.09 : 0.11
      focus += (z - focus) * (1 - Math.exp(-dt * 7))
      fade += ((points.length ? 1 : 0) - fade) * (1 - Math.exp(-dt * 4.5))
      for (const d of cells) {
        let target = d.base * (1 - 0.7 * fade),
          u = d.ax,
          w = d.ay
        for (const p of points) {
          const x = p.x - aspect * 0.5 - d.x,
            y = p.y - 0.609 + spacing * (0.76 - 0.33 * mix) - d.y * 0.462
          const f = Math.exp(-((x * x + 1.65 * y * y) / (0.042 + 0.041 * (p.pressure || 0.5))))
          target += f * (1.57 + (p.pressure || 0.5) * 0.54)
          u += (0.94 * x + 0.05 * Math.tanh((p.dx || 0) * 24)) * f
          w += (1.47 * y + 0.06 * Math.tanh((p.dy || 0) * 24)) * f
        }
        d.target = Math.min(2.15, target) * (1 - 0.46 * mix)
        d.u += (0.24 * Math.tanh(u / 0.24) - d.u) * (1 - Math.exp(-dt * (21 - 15 * mix)))
        d.w += (0.24 * Math.tanh(w / 0.24) - d.w) * (1 - Math.exp(-dt * (21 - 15 * mix)))
      }
      const steps = Math.max(1, Math.ceil(120 * dt)),
        t = dt / steps
      const rate = 390 - 260 * mix,
        damp = Math.exp(-t * (8 + 9 * mix))
      for (let i = 0; i < steps; i++) {
        for (let d of cells) {
          let lap = 0
          for (let n of d.adj) lap += n.h - d.h - (n.base - d.base) * (1 - 0.7 * fade)
          d.v = damp * (d.v + t * (rate * (d.target - d.h) + 28 * lap))
        }
        for (let d of cells) d.h = Math.min(2.38, Math.max(0.015, d.h + t * d.v))
      }
      let j = 0,
        speed = 0
      // Cull only after integrating; neighbouring fields can travel back into view.
      const x0 = (frame.focusX ?? 0.5) * aspect * (1 - 1 / zoom) - aspect * 0.5
      const y0 = (frame.focusY ?? 0.5) * (1 - 1 / zoom)
      for (let d of cells) {
        const y = 0.609 + 0.462 * d.y
        if (
          d.x < x0 - spacing * 0.65 ||
          d.x > x0 + aspect / zoom + spacing * 0.65 ||
          y + spacing * 0.5 < y0 ||
          y - spacing * (0.5 + d.h * 0.89) > y0 + 1 / zoom
        )
          continue
        speed = Math.max(speed, Math.abs(d.v))
        values[j++] = d.x
        values[j++] = d.y
        values[j++] = d.h
        values[j++] = spacing
        values[j++] = d.u
        values[j++] = d.w
        values[j++] = d.noise
      }
      visible = j / 7
      frame.strain = Math.min(1, speed / 22)
      gl.bindBuffer(array, instance)
      gl.bufferData(array, values, gl.DYNAMIC_DRAW)
    },
    draw() {
      const depthPass = post?.begin()
      gl.uniform1f(horizon, 0)
      const coarse = gl.drawingBufferHeight * zoom < 520
      gl.drawElementsInstanced(
        gl.TRIANGLES,
        coarse ? indices.length - detailed : detailed,
        gl.UNSIGNED_SHORT,
        coarse ? detailed * 2 : 0,
        visible,
      )
      gl.uniform1f(horizon, 1)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      if (depthPass) post.present(focus, zoom)
    },
    dispose() {
      post?.dispose()
      for (let b of buffers) gl.deleteBuffer(b)
    },
  }
}
// Orthographic lens. Depth in this pass is the same linear camera coordinate
// used to resolve occlusions between spikes in the first pass.
function lens(gl, main) {
  const program = gl.createProgram()
  const source = `#version 300 es
precision highp float;
uniform sampler2D plate;
uniform highp sampler2D depths;
uniform float focus;
uniform float width;
out vec4 frag;
void main(){
  vec2 px=1./vec2(textureSize(plate,0));
  vec2 uv=gl_FragCoord.xy*px;
  float z=(.5-texture(depths,uv).r)/.145;
  vec3 center=textureLod(plate,uv,0.).rgb;
  float rad=smoothstep(.14,.91,abs(z-focus))*.013*width/px.y;
  float mip=max(0.,log2(rad+.1)-1.35);
  vec3 c=center;
  if(rad>.3){
    vec3 sum=vec3(0.);
    float w=0.;
    vec2 a=px*rad;
    vec2 ray=vec2(1.,0.);
    for(int i=0;i<10;i++){
      vec2 at=uv+a*ray*sqrt((float(i)+.5)*.1);
      vec3 sampleColor=textureLod(plate,at,mip).rgb;
      float weight=.7+sampleColor.g;
      sum+=sampleColor*weight;
      w+=weight;
      ray=mat2(-.73737,.67549,-.67549,-.73737)*ray;
    }
    c=sum/w;
  }else{
    c=mix(c,textureLod(plate,uv,1.).rgb,.2);
  }
  float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))-.5;
  frag=vec4(c+grain*.017,1.);
}`
  for (const [type, text] of [
    [
      gl.VERTEX_SHADER,
      `#version 300 es
  void main(){gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);}`,
    ],
    [gl.FRAGMENT_SHADER, source],
  ]) {
    const s = gl.createShader(type)
    gl.shaderSource(s, text)
    gl.compileShader(s)
    gl.attachShader(program, s)
    gl.deleteShader(s)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    return
  }
  gl.useProgram(program)
  gl.uniform1i(gl.getUniformLocation(program, 'plate'), 1)
  gl.uniform1i(gl.getUniformLocation(program, 'depths'), 2)
  const focus = gl.getUniformLocation(program, 'focus'),
    width = gl.getUniformLocation(program, 'width')
  gl.useProgram(main)
  const fbo = gl.createFramebuffer(),
    rgb = gl.createTexture(),
    depth = gl.createTexture()
  let w, h
  const target = gl.TEXTURE_2D
  function attach(tex, unit, mode, attachment, internal, format, type) {
    gl.activeTexture(unit)
    gl.bindTexture(target, tex)
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, mode)
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, mode === gl.NEAREST ? mode : gl.LINEAR)
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texImage2D(target, 0, internal, w, h, 0, format, type, null)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, attachment, target, tex, 0)
  }
  return {
    begin() {
      if (gl.drawingBufferWidth * gl.drawingBufferHeight < 230000) return false
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
      if (w !== gl.drawingBufferWidth || h !== gl.drawingBufferHeight) {
        w = gl.drawingBufferWidth
        h = gl.drawingBufferHeight
        attach(
          rgb,
          gl.TEXTURE1,
          gl.LINEAR_MIPMAP_LINEAR,
          gl.COLOR_ATTACHMENT0,
          gl.RGBA8,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
        )
        attach(
          depth,
          gl.TEXTURE2,
          gl.NEAREST,
          gl.DEPTH_ATTACHMENT,
          gl.DEPTH_COMPONENT24,
          gl.DEPTH_COMPONENT,
          gl.UNSIGNED_INT,
        )
      }
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        return false
      }
      gl.clear(gl.DEPTH_BUFFER_BIT)
      return true
    },
    present(z, zoom) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.activeTexture(gl.TEXTURE1)
      gl.generateMipmap(target)
      gl.useProgram(program)
      gl.uniform1f(focus, z)
      gl.uniform1f(width, 1 / zoom)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.useProgram(main)
    },
    dispose() {
      gl.deleteFramebuffer(fbo)
      gl.deleteProgram(program)
      gl.deleteTexture(rgb)
      gl.deleteTexture(depth)
    },
  }
}
