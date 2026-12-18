// Contact sonification. Frequencies (body / surface), levels and decay
// constants are artistic choices, not measured material properties.
const voices = [
  [450, 3650, 0.38, 0.115, 0.078], // silk
  [136, 830, 0.58, 0.06, 0.109], // mercury
  [220, 1500, 0.64, 0.062, 0.061], // velvet
  [830, 4420, 0.12, 0.056, 0.048], // ice
  [660, 4930, 0.22, 0.093, 0.027], // leaf
  [455, 2570, 0.32, 0.13, 0.078], // sand
  [145, 1280, 0.52, 0.053, 0.13], // gelatin
  [258, 1840, 0.3, 0.072, 0.18], // ink
  [760, 4800, 0.28, 0.182, 0.04], // paper
  [460, 5400, 0.18, 0.042, 0.11], // film
  [169, 1040, 0.58, 0.09, 0.068], // clay
  [88, 648, 0.75, 0.17, 0.154], // ferrofluid
]
const unit = (x) => Math.min(1, Math.max(0, x))
const random = () => Math.random() * 2 - 1

function noise(ctx, seconds, channels = 1, room = false) {
  const buffer = ctx.createBuffer(channels, Math.ceil(seconds * ctx.sampleRate), ctx.sampleRate)
  for (let i = 0; i < channels; i++) {
    const data = buffer.getChannelData(i)
    for (let j = 0; j < data.length; j++) {
      const t = j / ctx.sampleRate
      data[j] = random() * (room ? (t < 0.009 ? 0 : Math.exp(-31 * t)) : 1)
    }
  }
  return buffer
}

// An impact excites a short-lived cloud of resonators. Each contact has
// different modes. The liquid's pitch rises as the displaced neck closes.
function impact(ctx, index, force, mix, event) {
  const water = index === 1 || index === 7 || (index === 3 && mix > 0.92)
  const crack = index === 3 && !water
  const foil = index === 4
  const sand = index === 5
  const buffer = ctx.createBuffer(
    1,
    Math.ceil(ctx.sampleRate * (crack ? 0.4 : water || index >= 6 ? 0.24 : 0.115)),
    ctx.sampleRate,
  )
  const data = buffer.getChannelData(0)
  const rate = ctx.sampleRate
  const tuning = (1 + 0.19 * random()) * (1.09 - 0.25 * force)
  function mode(start, frequency, level, decay, glide = 0, roughness = 0) {
    let phase = 0,
      envelope = level
    const step = (2 * Math.PI * frequency * tuning) / rate
    const loss = Math.exp(-1 / (rate * decay))
    const offset = Math.floor(start * rate)
    const end = Math.min(data.length, offset + Math.ceil(rate * decay * 6))
    for (let i = offset; i < end; i++) {
      const time = (i - offset) / rate
      phase += step * (1 + glide * (1 - Math.exp(-time * 49)))
      data[i] += Math.min(1, time * 1400) * envelope * (Math.sin(phase) + random() * roughness)
      envelope *= loss
    }
  }
  if (index === 6) {
    mode(0, 117 + 42 * mix, 0.31, 0.066, -0.44)
    mode(0.019, 196, 0.12, 0.03, 0.53)
    mode(0.082, 221, 0.072, 0.051, -0.42)
  } else if (index === 8) {
    for (let i = 0; i < (event ? 20 : 5); i++)
      mode(Math.random() * 0.06, 740 + Math.random() * 3200, 0.048, 0.005, -0.58, 1.36)
  } else if (index === 9) {
    if (event) {
      mode(0, 224, 0.28, 0.021, 4.8, 0.21)
      mode(0.004, 1280, 0.072, 0.016, -0.56, 0.54)
    } else mode(0.002, 624, 0.052, 0.034, 0.53)
  } else if (index === 10) {
    mode(0, 144, 0.3, 0.026, -0.7, 0.29)
    if (mix > 0.2) mode(0.019, 340, 0.14 * mix, 0.025, 0.58)
  } else if (index === 11) {
    mode(0, 110, 0.22, 0.058, 0.2)
    mode(0.008, 434, 0.038, 0.082, -0.33)
  } else mode(0, water ? 122 : 188, 0.21, 0.017, -0.46, 0.09)
  if (water) {
    mode(0.003, 310, 0.17, 0.032, 1.01 + force * 0.45)
    mode(0.011, 620, 0.043, 0.019, 0.7)
  } else if (crack) {
    mode(0, 790, 0.18, 0.009, -0.46, 0.85)
    mode(0.003, 1520, 0.042, 0.074)
    mode(0.002, 3360, 0.024, 0.054)
    mode(0.012, 544, 0.042, 0.081, -0.36)
  }
  if (crack || foil || sand) {
    const count = crack ? 10 : foil ? 5 : 15
    for (let i = 0; i < count; i++) {
      const delay = Math.random() ** 2 * (crack ? 0.16 : foil ? 0.035 : 0.074)
      const f = (crack ? 1840 : foil ? 3200 : 1880) * (1 + 0.65 * random())
      const gain = (crack ? 0.104 : foil ? 0.081 : 0.05) * (1 - (0.64 * i) / count)
      mode(delay, f, gain, 0.001 + Math.random() * (crack ? 0.009 : 0.003), -0.32, 0.65)
    }
  }
  return buffer
}

export class Sound {
  enabled = false
  contacts = new Set()
  lastHit = -1
  distance = 0

  init(ctx) {
    this.ctx = ctx
    this.carrier = noise(ctx, 2.53)
    this.bus = ctx.createGain()
    this.master = ctx.createGain()
    this.master.gain.value = 0
    const room = ctx.createConvolver(),
      wet = ctx.createGain()
    room.buffer = noise(ctx, 0.2, 2, true)
    wet.gain.value = 0.22
    const limiter = ctx.createDynamicsCompressor()
    limiter.threshold.value = -13
    limiter.knee.value = 5
    limiter.ratio.value = 9
    limiter.attack.value = 0.002
    limiter.release.value = 0.14
    this.bus.connect(room).connect(wet).connect(limiter)
    this.bus.connect(limiter).connect(this.master).connect(ctx.destination)
  }

  async toggle() {
    const Context = window.AudioContext || window.webkitAudioContext
    if (!Context) return false
    try {
      if (!this.ctx) this.init(new Context({ latencyHint: 'interactive' }))
      const ctx = this.ctx
      clearTimeout(this.muteTimer)
      this.enabled = !this.enabled
      if (!this.enabled) {
        this.stop()
        this.muteTimer = setTimeout(() => ctx.suspend().catch(() => {}), 460)
      } else await ctx.resume()
    } catch {
      this.enabled = false
    }
    return this.enabled
  }

  start() {
    const ctx = this.ctx,
      source = ctx.createBufferSource()
    source.buffer = this.carrier
    source.loop = true
    const pan = ctx.createStereoPanner()
    const gain = ctx.createGain()
    gain.gain.value = 0
    gain.connect(pan).connect(this.bus)
    function band(q, amount) {
      const filter = ctx.createBiquadFilter(),
        level = ctx.createGain()
      filter.type = 'bandpass'
      filter.Q.value = q
      level.gain.value = amount
      source.connect(filter).connect(level).connect(gain)
      return filter.frequency
    }
    const [body, grain, bodyLevel, grainLevel] = voices[this.index]
    const low = band(1.12, bodyLevel),
      high = band(1.56, grainLevel)
    low.value = body
    high.value = grain
    source.start(0, Math.random() * 2)
    this.rub = { source, pan: pan.pan, low, high, level: gain.gain }
  }

  lift() {
    if (!this.rub) return
    const now = this.ctx.currentTime
    const decay = voices[this.index][4]
    this.rub.level.setTargetAtTime(0, now, decay)
    this.rub.source.stop(now + decay * 7)
    this.rub = null
  }

  stop() {
    if (!this.ctx) return
    this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.014)
    this.lift()
    this.contacts.clear()
    this.distance = 0
  }

  update(frame, index) {
    const hit = frame.impact
    if (hit) delete frame.impact
    if (!this.enabled) return
    const { dt, points, aspect, zoom, mix } = frame
    const ctx = this.ctx,
      now = ctx.currentTime
    if (this.index !== index) {
      this.stop()
      this.index = index
    }
    if (!points.length && !hit && !this.rub) return
    if (ctx.state !== 'running') {
      if (points.length && !this.resuming) {
        this.resuming = ctx
          .resume()
          .catch(() => {})
          .finally(() => {
            this.resuming = null
          })
      }
      return
    }
    const focus = frame.focusX ?? 0.5
    const panAt = (x) => (unit(focus + (x / aspect - focus) * zoom) - 0.5) * 1.5
    let down = false,
      travel = 0,
      x = 0,
      pressure = 0,
      direction = 0
    for (const p of points) {
      if (!this.contacts.has(p.id)) down = true
      x += p.x
      travel += Math.hypot(p.dx, p.dy)
      direction += p.dy + 0.48 * p.dx
      pressure += p.pressure || 0.5
    }
    this.contacts.clear()
    for (const p of points) this.contacts.add(p.id)
    const n = Math.max(1, points.length)
    const pan = panAt(x / n)
    pressure = unit(pressure / n)
    const speed = (travel * Math.sqrt(zoom)) / (n * Math.max(0.005, dt))
    const strain = unit(frame.strain || 0)
    const motion = Math.sqrt(1 - Math.exp(-1.45 * speed))
    const force = unit(0.14 + 0.4 * pressure + 0.43 * motion + 0.18 * strain)
    if (down || hit) this.master.gain.setTargetAtTime(0.84, now, 0.005)
    if (points.length) {
      if (!this.rub) this.start()
      const { level, source, low, high, pan: position } = this.rub
      const [body, grain] = voices[index]
      // Napping the velvet against the pile brightens the high band.
      const bias = direction / Math.max(0.0001, travel)
      const pitch =
        (1 - 0.22 * pressure + 0.092 * Math.log2(zoom)) * (1 + (index === 0 ? 0.36 : -0.24) * mix)
      position.setTargetAtTime(pan, now, 0.027)
      low.setTargetAtTime(body * (0.77 + 0.78 * motion + 0.31 * strain) * pitch, now, 0.048)
      high.setTargetAtTime(
        grain * (0.74 + 0.52 * motion - (index === 2 ? 0.43 : 0.12) * bias) * pitch,
        now,
        0.04,
      )
      source.playbackRate.setTargetAtTime(0.46 + 0.55 * motion, now, 0.034)
      const friction = motion * (0.51 + 0.48 * pressure) + 0.13 * strain
      // If a render stalls the carrier must fall silent without new input.
      level.cancelScheduledValues(now)
      level.setTargetAtTime(unit(friction) * (1 + 0.06 * random()), now, 0.036)
      level.setTargetAtTime(0, now + 0.16, 0.064)
    } else {
      this.lift()
      this.distance = 0
    }
    this.distance += travel / n
    const particle = (index === 4 || index === 5) && this.distance > 0.024
    const onset = down && (index !== 3 || mix > 0.92)
    if ((hit || particle || onset) && now - this.lastHit > 0.029) {
      const amount = unit(hit?.force ?? force)
      const source = ctx.createBufferSource(),
        gain = ctx.createGain(),
        position = ctx.createStereoPanner()
      source.buffer = impact(ctx, index, amount, mix, Boolean(hit))
      gain.gain.value = (0.24 + 0.76 * amount) * (particle ? 0.7 : 1)
      position.pan.value = hit ? panAt(hit.x) : pan
      source.connect(gain).connect(position).connect(this.bus)
      source.start()
      this.lastHit = now
      this.distance = -Math.random() * 0.026
    }
  }
}
