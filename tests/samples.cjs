const { chromium } = require('playwright')
;(async () => {
  const b = await chromium.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
  })
  try {
    const p = await b.newPage({ viewport: { width: 1280, height: 800 } })
    p.on('console', (x) => console.log(x.text()))
    await p.goto('http://localhost:3000/src/')
    await p.evaluate(async () => {
      document.body.innerHTML =
        '<canvas width="1280" height="800" style="position:fixed;inset:0"></canvas>'
      window.gl = document.querySelector('canvas').getContext('webgl2', { preserveDrawingBuffer: true })
      window.lib = await import('/src/engine.js')
      const base = document.createElement('base')
      base.href = '/'
      document.head.append(base)
    })
    for (let i = Number(process.env.FROM || 0); i < Number(process.env.END || 12); i++) {
      const name = await p.evaluate(async (i) => {
        window.sim?.dispose()
        await lib.prepare(i)
        window.sim = lib.mount(gl, i, lib.hasTexture(i) ? await lib.loadImage(i) : null)
        window.f = { aspect: 1.6, zoom: 1, mix: 0, dt: 0.016, time: 0, points: [] }
        sim.draw(f)
        return lib.names[i]
      }, i)
      await p.screenshot({ path: '/tmp/frame-' + name + '.png' })
      if (process.env.STILLS) continue
      await p.evaluate(() => {
        for (let i = 0; i < 30; i++) {
          const t = i / 30
          f.points = [
            {
              x: 0.5 + 0.65 * t,
              y: 0.6 - 0.17 * Math.sin(4 * t),
              dx: 0.65 / 30,
              dy: ((-0.17 * 4) / 30) * Math.cos(4 * t),
              id: 1,
              pressure: 0.5,
              age: t * 0.5,
            },
          ]
          sim.draw(f)
        }
        console.log(gl.getError())
      })
      await p.screenshot({ path: '/tmp/frame-' + name + '-drag.png' })
    }
  } finally {
    await b.close()
  }
})()
