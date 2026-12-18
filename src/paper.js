// Units are screen heights. The sheet's rest crease, tear front and sizing
// (the water-absorbent layer) live on the same grid independently of zoom.
const H = 320,
  W = H * 3,
  KEY = 'tactile.washi.1'
const { min, max, exp, hypot } = Math

// A tile of tangled cellulose fibres. Paired light/shadow traces give each
// filament a tiny raised edge. The dye and grain channels remain independent.
function fibres(n) {
  let state = 461
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
  const bytes = new Uint8Array(n * n * 4)
  for (let k = 0; k < bytes.length; k += 4) {
    bytes[k] = random() * 256
    bytes[k + 1] = random() * 256
    bytes[k + 2] = 128
  }
  for (let i = 0; i < n * 28; i++) {
    let x = n * random(),
      y = n * random(),
      angle = random() * 6.28
    const size = 3 + random() ** 3 * 46,
      contrast = 24 + random() * 85,
      direction = random() < 0.5 ? 1 : -1
    const bend = (random() - 0.5) * 0.09
    for (let j = 0; j < size; j++) {
      angle += bend + (random() - 0.5) * 0.18
      x += Math.cos(angle)
      y += Math.sin(angle)
      const u = Math.floor(x) & (n - 1),
        v = Math.floor(y) & (n - 1)
      const a = (v * n + u) * 4,
        b = (((v + 1) & (n - 1)) * n + u) * 4
      const s = contrast * Math.sin((j / size) * Math.PI)
      bytes[a + 2] = max(0, min(255, bytes[a + 2] + s * direction))
      bytes[b + 2] = max(0, min(255, bytes[b + 2] - s * direction * 0.53))
      bytes[a + 3] = max(bytes[a + 3], s * 2)
    }
  }
  return bytes
}

export function create(gl, program) {
  const data = new Uint8Array(W * H * 4)
  function map(name, unit, w, h, array, wrap) {
    const t = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, array)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap)
    gl.uniform1i(gl.getUniformLocation(program, name), unit)
    return t
  }
  const seed = map('pulp', 1, 512, 512, fibres(512), gl.REPEAT)
  const plate = map('imprint', 2, W, H, null, gl.CLAMP_TO_EDGE)
  const springLoc = gl.getUniformLocation(program, 'bend[0]')
  const springs = new Float32Array(20)
  const fingers = new Map()
  let changed = false,
    x0 = 0,
    y0 = 0,
    x1 = W,
    y1 = H
  function reset() {
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 128
      data[i + 1] = data[i + 2] = data[i + 3] = 0
    }
    springs.fill(0)
    fingers.clear()
    x0 = 0
    y0 = 0
    x1 = W
    y1 = H
    changed = false
    try {
      localStorage.removeItem(KEY)
    } catch {}
  }
  resetState()
  function resetState() {
    for (let i = 0; i < data.length; i += 4) data[i] = 128
    try {
      const stored = localStorage.getItem(KEY)
      if (!stored) return
      // 6 + 6 + 3 bits per sample, safe UTF-16. Keep storage small even
      // after many strokes, and reserve space for the other materials.
      if (stored.length === data.length / 4)
        for (let i = 0; i < stored.length; i++) {
          const q = stored.charCodeAt(i)
          data[4 * i] = (q & 63) * 4
          data[4 * i + 1] = ((q >> 6) & 63) * 4
          data[4 * i + 2] = ((q >> 12) & 7) * 36
        }
    } catch {}
  }

  // Interpolate full pointer segments. Each stroke permanently compresses a
  // narrow centre and lifts one side of its fold. Above the material's yield
  // stress, the two lips separate and expose the darker paper underneath.
  function press(x, y, p, f, frame) {
    const { dt, mix, zoom } = frame
    const force = p.pressure || 0.5
    const dx = p.dx,
      dy = p.dy
    const travel = hypot(dx, dy)
    const speed = min(3, travel / max(0.006, dt))
    const z = 1 / Math.sqrt(zoom)
    f.path += travel
    const stress = speed * (0.78 + force * 0.43) + max(0, force - 0.57)
    f.load += (stress - f.load) * (1 - exp(-dt * 22))
    const pierce = p.age > 0.92 - mix * 0.53 && f.path < 0.041 * z
    if (pierce || (f.path > 0.018 * z && f.load > (0.49 - 0.36 * mix) * z)) f.torn = true
    const opening = f.torn ? min(1, 0.32 + 0.29 * f.load + force * 0.29 + mix * 0.32) : 0
    const a = pierce ? 0.036 : 0.013 + min(0.014, f.path * 0.038)
    const gap = a * opening * z
    f.width += (gap - f.width) * (1 - exp(-dt * 17))
    if (opening && (!f.snapped || (travel > 0.004 && f.path - f.snapAt > 0.042))) {
      f.snapped = true
      f.snapAt = f.path
      frame.impact = { force: min(1, opening), x: p.x }
    }
    if (travel > 0.0001) {
      f.tx = dx / travel
      f.ty = dy / travel
    }
    const steps = min(100, 1 + Math.floor(travel * H * 0.46))
    const radius = (0.064 + mix * 0.055) * z
    const weight = min(1, 0.05 + (travel / steps) * H * 0.48 + dt * 5)
    for (let s = 0; s < steps; s++) {
      const cx = (x + 1.5 - (dx * s) / steps) * H,
        cy = (y - (dy * s) / steps) * H
      const rad = radius * H
      const left = max(0, Math.floor(cx - rad)),
        right = min(W, Math.ceil(cx + rad))
      const top = max(0, Math.floor(cy - rad)),
        bottom = min(H, Math.ceil(cy + rad))
      if (left >= right || top >= bottom) continue
      x0 = min(x0, left)
      x1 = max(x1, right)
      y0 = min(y0, top)
      y1 = max(y1, bottom)
      for (let j = top; j < bottom; j++)
        for (let i = left; i < right; i++) {
          const u = (i - cx) / rad,
            v = (j - cy) / rad
          const q = u * u + v * v
          if (q > 1) continue
          const d = (i + j * W) * 4
          const r = Math.sqrt(q)
          const side = f.tx * v - f.ty * u
          const target =
            128 +
            (0.7 + force * 0.45) * (-99 * exp(-q * 29) + side * 210 * exp(-q * 4)) * (1 - 0.48 * mix)
          // Plastic strain records the deepest part of a pass as the
          // finger moves away. Water lets a second pass relax previous folds.
          const retain = Math.abs(target - 128) > Math.abs(data[d] - 128) ? 1 : 0.002 + mix * 0.09
          const next = data[d] + (target - data[d]) * weight * (1 - q) * retain
          data[d] = Math.round(max(0, min(255, next)))
          if (f.torn) {
            const edge = 0.5 + (f.width - r * radius) * 12
            data[d + 1] = max(data[d + 1], min(255, edge * 255))
          }
          const stain = (1 - r * r) ** 2 * mix * 255
          data[d + 2] = max(data[d + 2], stain)
        }
    }
    frame.strain = max(frame.strain || 0, min(1, 0.21 + f.load * 0.52))
    changed = true
  }
  return {
    reset,
    save() {
      if (!changed) return
      try {
        let s = ''
        const compact = new Uint16Array(data.length / 4)
        for (let i = 0; i < data.length; i += 4) {
          compact[i / 4] = (data[i] >> 2) | ((data[i + 1] >> 2) << 6) | ((data[i + 2] >> 5) << 12)
        }
        for (let i = 0; i < compact.length; i += 8192)
          s += String.fromCharCode(...compact.subarray(i, i + 8192))
        localStorage.setItem(KEY, s)
        changed = false
      } catch {}
    },
    dispose() {
      gl.deleteTexture(seed)
      gl.deleteTexture(plate)
    },
    update(frame) {
      const { points, aspect, dt, mix } = frame
      for (const p of points) {
        let f = fingers.get(p.id)
        if (!f || !f.down) {
          f = {
            path: 0,
            load: 0,
            x: p.x - aspect * 0.5,
            y: p.y,
            width: 0,
            tx: 1,
            ty: 0,
            flex: 0,
            v: 0,
            down: true,
          }
          fingers.set(p.id, f)
        }
        f.x = p.x - aspect * 0.5
        f.y = p.y
        press(f.x, f.y, p, f, frame)
      }
      springs.fill(0)
      let at = 0
      for (const [id, f] of fingers) {
        f.down = points.some((p) => p.id === id)
        // Damped bending mode. Soggy fibres yield more and recover slowly.
        const target = f.down ? (0.74 + f.load * 0.13) * (1 + 0.35 * mix) : 0
        const n = 1 + Math.floor(dt * 100),
          t = dt / n
        for (let j = 0; j < n; j++) {
          f.v = (f.v + t * (target - f.flex) * (490 - 175 * mix)) * exp(-t * (19 + 9 * mix))
          f.flex += f.v * t
        }
        if (!f.down && Math.abs(f.flex) + Math.abs(f.v) < 0.002) {
          fingers.delete(id)
          continue
        }
        if (at < 20) {
          springs.set([f.x, f.y, f.flex, f.torn ? 0.55 : 1], at)
          at += 4
        }
      }
      gl.uniform4fv(springLoc, springs)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, seed)
      gl.activeTexture(gl.TEXTURE2)
      gl.bindTexture(gl.TEXTURE_2D, plate)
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
          data,
          4 * (y0 * W + x0),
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
uniform sampler2D pulp,imprint;
uniform vec4 bend[5];
vec4 paperNoise(vec2 p){return texture(pulp,p/512.);}
vec4 surfaceAt(vec2 p){return texture(imprint,vec2(p.x/3.+.5,p.y));}
// A sheet folds sharply along the apex. Face curvature attenuates into the
// surrounding stock and the unlit side falls into occlusion at its foot.
float pleat(float s,float width){
  float side=smoothstep(-.0015,.0015,s);
  return mix(.38,-.71,side)*exp(-abs(s)/width);
}
vec3 material(vec2 p){
  p.x-=uAspect*.5;
  vec2 elastic=vec2(0.);
  float compression=0.;
  for(int i=0;i<5;i++){
    vec4 b=bend[i];
    if(b.z==0.)continue;
    vec2 d=(p-b.xy)*6.7;
    float w=exp(-dot(d,d)*1.68)*b.z*b.w;
    elastic+=d*w;
    compression+=w;
  }
  p+=elastic*.034;
  vec4 gr=paperNoise(p*840.);
  vec4 fine=paperNoise(p*2300.);
  vec4 broad=paperNoise(p*6.4)*.55+paperNoise(p*13.6)*.29+paperNoise(p*28.)*.16;
  vec4 soft=paperNoise(p*66.)*.46+paperNoise(p*152.)*.32+paperNoise(p*360.)*.22;
  vec2 tremor=(soft.xy-.5)*.00094+(gr.xy-.5)*.00052;
  vec2 map=p+tremor*2.;
  vec4 m=surfaceAt(map);
  vec2 h=vec2(.003125,0.);
  vec2 crease=vec2(surfaceAt(map+h).r-surfaceAt(map-h).r,surfaceAt(map+h.yx).r-surfaceAt(map-h.yx).r);
  float wet=m.b;
  float lint=(gr.b-.50)*.26+(fine.b-.5)*.22+(gr.a-.18)*.043;
  float grain=lint+(gr.x-.5)*.11+(fine.y-.5)*.12+(soft.r-.5)*.16+(broad.y-.5)*.08;
  float x=p.x-.04,y=p.y-.49;
  float waviness=(broad.r-.5)*.026+(soft.g-.5)*.003;
  float a=y+.39*x-.044*x*x+waviness*.75;
  float b=y-.5*x+.10*x*x-waviness;
  float c=y+.82*x+.018*x*x+waviness*.62;
  // Fold fans converge at a common point.
  float facet=pleat(a,.132)*(.63+.33*smoothstep(-.065,.02,x));
  facet+=pleat(b,.071)*(.57-.42*smoothstep(-.07,.07,x));
  facet+=pleat(c,.068)*(.30-.32*smoothstep(-.035,.045,x));
  facet-=pleat(y+.52*x+.313-.081*x*x+waviness,.096)*.37;
  facet+=pleat(y+.14*x+.345-.046*x*x+waviness,.067)*.41;
  facet-=pleat(y+.32*x-.295-.24*x*x+waviness,.039)*.22;
  facet+=pleat(y+.21*x-.316-.031*x*x+waviness,.127)*.54;
  float slope=dot(crease,vec2(.41,.95));
  float shine=dot(elastic,vec2(-.72,-.63));
  float light=.635+facet*.93+slope*2.74+shine-.21*compression;
  light+=.13*(.39-p.y)-.072*x;
  light=clamp(light,.072,1.02);
  light*=1.+grain;
  vec3 paper=mix(vec3(.044,.036,.034),vec3(.99,.924,.791),light);
  paper*=1.-wet*.38;
  paper+=wet*max(0.,slope*2.+shine)*vec3(.87,.91,.92);
  // A deckled hem turns across the frame, above a darker second sheet.
  float mottled=(soft.g-.5)*.012+(gr.g-.5)*.005+(fine.r-.5)*.002;
  float edge=.403-.46*x+.104*x*x-y+(broad.a-.43)*.13;
  float tear=(.5-m.g)/12.+(broad.r-.5)*.011*smoothstep(.05,.33,m.g);
  float d=min(tear,edge)+mottled;
  float lip=exp(-abs(d)*121.);
  float curl=max(0.,exp(-abs(d)*35.)-.225);
  float bevel=clamp(.7+dot(crease,vec2(1.1,.6))-.42*sign(a),.23,1.4);
  float thickness=.0034+(soft.g-.33)*.006+(gr.a+fine.a)*.0026;
  float fibres=1.-smoothstep(.0004,.0039,abs(d+thickness*.28)-gr.a*.0022);
  float under=smoothstep(-thickness-.001,-thickness,d);
  vec3 board=vec3(.18,.162,.147)*(1.+grain*1.6+facet*.28+(broad.r-.5)*.42);
  board*=.96-.87*curl+.27*shine+slope-.35*m.g;
  board+=vec3(.27,.232,.197)*exp(-abs(edge+.083)*64.);
  vec3 wall=vec3(.70,.596,.477)*(.66+grain*1.6+soft.r*.44)*bevel;
  paper*=1.+lip*.48+(curl-lip)*(.42+dot(crease,vec2(1.,1.)));
  float secondEdge=.31-.32*x+y-.038*x*x+(broad.a-.4)*.096+mottled;
  float drop=exp(-abs(secondEdge)*18.);
  vec3 leaf=vec3(.732,.66,.527)*(.845+facet*.26+grain*1.2+.36*drop+2.8*slope+shine-.27*wet);
  paper*=1.-drop*.79;
  float deckle=1.-smoothstep(.0,.009,abs(secondEdge)+.005*gr.g);
  paper=mix(leaf,paper,smoothstep(-.001,.001,secondEdge))+vec3(.95,.89,.77)*deckle*(.38+fine.a);
  vec3 color=mix(board,mix(wall,paper,smoothstep(-.0004,.0004,d)),under);
  color+=vec3(.97,.89,.75)*fibres*(.12+gr.a*.37+fine.a*.29);
  // Loose hairs catch the light at a cut, extending beyond its wall.
  float flyaway=smoothstep(.38,.67,gr.a)*smoothstep(-.016,-.006,d)*(1.-smoothstep(-.004,.005,d));
  color+=vec3(.65,.55,.42)*flyaway;
  return color;
}
`
