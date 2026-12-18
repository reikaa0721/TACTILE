// Sample submitted scene frames with a pointer held down and moved on every rAF.
const { chromium } = require('playwright')
const url = process.env.URL || 'http://localhost:3000/'
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.BROWSER || '/usr/bin/chromium',
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--enable-precise-memory-info'],
  })
  try {
    for (let [width, height, isMobile] of [
      [1366, 768, false],
      [390, 844, true],
    ]) {
      const p = await b.newPage({
        viewport: { width, height },
        isMobile,
        hasTouch: isMobile,
        deviceScaleFactor: isMobile ? 2 : 1,
      })
      p.on('pageerror', console.error)
      p.on('console', (x) => x.type() === 'error' && console.error(x.text()))
      await p.addInitScript(() => {
        const proto = WebGL2RenderingContext.prototype
        window.log = []
        window.counts = {}
        for (const key of [
          'Buffer',
          'Program',
          'Texture',
          'VertexArray',
          'Shader',
          'Framebuffer',
          'Renderbuffer',
        ])
          for (const op of ['create', 'delete']) {
            const fn = op + key,
              orig = proto[fn]
            proto[fn] = function (...a) {
              counts[key] = (counts[key] || 0) + (op === 'create' ? 1 : -1)
              return orig.apply(this, a)
            }
          }
        for (const key of ['uniform2f']) {
          const orig = proto[key]
          proto[key] = function (...a) {
            if (a[1] === this.canvas.width && a[2] === this.canvas.height)
              log.push([performance.now(), this.canvas.width, this.canvas.height])
            return orig.apply(this, a)
          }
        }
      })
      await p.goto(url)
      const cdp = await p.context().newCDPSession(p)
      console.log(
        await p.evaluate(() => {
          const g = document.querySelector('canvas').getContext('webgl2')
          return [
            navigator.userAgent,
            innerWidth,
            innerHeight,
            g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),
          ]
        }),
      )
      const first = Number(process.env.FROM || 1)
      for (let i = first; i <= Number(process.env.END || 12); i++) {
        if (i === first) await p.locator('nav button:nth-child(' + i + ')').evaluate((b) => b.click())
        else await p.locator('#next').click()
        await p.waitForSelector('nav button:nth-child(' + i + ')[aria-current=true]')
        await p.waitForTimeout(550)
        await p.mouse.move(width * 0.44, height * 0.5)
        await p.mouse.down()
        const result = await p.evaluate(async () => {
          const c = document.querySelector('canvas')
          const start = performance.now()
          log.length = 0
          await new Promise((resolve) => {
            function tick() {
              const t = (performance.now() - start) * 0.001
              if (t > 5) return resolve()
              c.dispatchEvent(
                new PointerEvent('pointermove', {
                  bubbles: true,
                  pointerId: 1,
                  pointerType: 'mouse',
                  clientX: innerWidth * (0.5 + 0.23 * Math.sin(t * 3)),
                  clientY: innerHeight * (0.5 + 0.14 * Math.cos(t * 5)),
                  pressure: 0.52,
                }),
              )
              requestAnimationFrame(tick)
            }
            tick()
          })
          const frames = log.filter(([t]) => t - start > 1800)
          const intervals = frames
            .slice(1)
            .map(([t], i) => t - frames[i][0])
            .sort((a, b) => a - b)
          return {
            name: document.querySelector('h1').textContent,
            n: frames.length,
            fps: +((1000 * intervals.length) / (frames.at(-1)[0] - frames[0][0])).toFixed(1),
            p95: Math.round(intervals[Math.floor(0.95 * intervals.length)]),
            buffer: frames.at(-1).slice(1),
            counts,
            err: c.getContext('webgl2').getError(),
          }
        })
        await p.mouse.up()
        await cdp.send('HeapProfiler.collectGarbage')
        console.log(
          JSON.stringify({
            ...result,
            heapMB: Math.round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1e5) / 10,
          }),
        )
      }
      await p.close()
    }
  } finally {
    await b.close()
  }
})()
