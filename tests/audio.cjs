const { chromium } = require('playwright'),
  fs = require('fs')
;(async function () {
  const browser = await chromium.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
  })
  try {
    const page = await browser.newPage()
    page.on('console', (msg) => console.log(msg.type(), msg.text()))
    page.on('pageerror', (e) => console.log(e))
    await page.addScriptTag({
      content: fs
        .readFileSync('src/audio.js', 'utf-8')
        .replace('export class Sound', 'window.Sound=class Sound'),
    })
    await page.evaluate(async () => {
      const audio = new Sound()
      console.log(await audio.toggle(), audio.ctx.state, audio.ctx.sampleRate)
      const a = audio.ctx.createAnalyser()
      a.fftSize = 4096
      audio.master.connect(a)
      const vals = new Float32Array(a.fftSize)
      const frame = { zoom: 1, aspect: 1.65, mix: 0, dt: 0.02, points: [] }
      const stats = () => {
        a.getFloatTimeDomainData(vals)
        return [
          Math.max(...vals.map(Math.abs)),
          Math.sqrt(vals.reduce((n, v) => n + v * v, 0) / vals.length),
        ]
      }
      for (let i = 0; i < 12; i++) {
        let peak = 0,
          rms = 0,
          measurements = 0
        for (let step = 0; step < 44; step++) {
          frame.mix = step < 22 ? 0 : 1
          frame.points = [
            {
              x: 0.41 + step * 0.021,
              y: 0.5,
              dx: 0.021,
              dy: 0.004,
              age: step * 0.02,
              pressure: 0.64,
              id: 1,
            },
          ]
          if ([1, 3, 6, 8, 9].includes(i) && step % 7 === 0)
            frame.impact = { force: 1.1, x: frame.points[0].x }
          audio.update(frame, i)
          await new Promise((r) => setTimeout(r, 20))
          const [p, r] = stats()
          if (step > 5) {
            peak = Math.max(peak, p)
            rms += r
            measurements++
          }
        }
        frame.points = []
        audio.update(frame, i)
        console.log('material', i, 'peak', peak.toFixed(4), 'rms', (rms / measurements).toFixed(4))
      }
      await new Promise((r) => setTimeout(r, 900))
      console.log('released', stats().join(','))
      console.log('toggle', await audio.toggle())
      await new Promise((r) => setTimeout(r, 300))
      console.log('muted', stats().join(','))
    })
  } finally {
    await browser.close()
  }
})()
