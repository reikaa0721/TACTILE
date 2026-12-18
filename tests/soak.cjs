const { chromium } = require('playwright')
const assert = require('node:assert/strict')
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.BROWSER || '/usr/bin/chromium',
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
  })
  try {
    const p = await b.newPage()
    await p.goto('http://localhost:3000/src/')
    const cdp = await p.context().newCDPSession(p)
    await p.evaluate(async () => {
      const base = document.createElement('base')
      base.href = '/'
      document.head.append(base)
      const canvas = document.createElement('canvas')
      canvas.width = 128
      canvas.height = 80
      window.lib = await import('/src/engine.js')
      window.gl = canvas.getContext('webgl2')
      window.counts = {}
      for (const key of [
        'Buffer',
        'Texture',
        'VertexArray',
        'Program',
        'Shader',
        'Framebuffer',
        'Renderbuffer',
      ])
        for (const op of ['create', 'delete']) {
          const fn = op + key,
            orig = gl[fn]
          gl[fn] = function (...a) {
            counts[key] = (counts[key] || 0) + (op === 'create' ? 1 : -1)
            return orig.apply(gl, a)
          }
        }
      function scan(a) {
        if (a instanceof Float32Array)
          for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) throw Error('nonfinite ' + i)
      }
      for (const fn of ['bufferSubData', 'texSubImage2D', 'uniform4fv', 'uniform3fv']) {
        const orig = gl[fn]
        gl[fn] = function (...a) {
          scan(a.at(-1))
          return orig.apply(gl, a)
        }
      }
    })
    for (let j = 0; j < 4; j++) {
      const result = await p.evaluate(async (j) => {
        for (let i = 6; i < 12; i++) {
          await lib.prepare(i)
          const instance = lib.mount(gl, i, null)
          for (let n = 0; n < 100; n++) {
            const aspect = [1.6, 0.462, 2.12, 0.75][j],
              t = n * 0.04
            const points = Array.from({ length: Math.floor(n / 17) % 6 }, (_, id) => ({
              id,
              x: aspect * (0.5 + 0.47 * Math.sin(t * 4 + id * 0.02)),
              y: 0.5 + 0.49 * Math.cos(t * 4 + id * 0.14),
              dx: 0.07 * Math.sin(t * 5),
              dy: 0.06 * Math.cos(t * 5),
              age: t,
              pressure: id * 0.25,
            }))
            instance.draw({
              aspect,
              dt: n % 2 ? 0.04 : 0.012,
              zoom: 1 + (n % 5),
              mix: j / 3,
              time: t,
              points,
            })
            if (n === 79) instance.reset()
          }
          instance.save()
          instance.dispose()
        }
        gl.finish()
        return { counts, err: gl.getError(), lost: gl.isContextLost() }
      }, j)
      await cdp.send('HeapProfiler.collectGarbage')
      console.log(j, result, await cdp.send('Runtime.getHeapUsage'))
      assert.equal(result.err, 0)
      assert(!result.lost)
      assert(Object.values(result.counts).every((x) => x === 0))
    }
  } finally {
    await b.close()
  }
})()
