const { webkit } = require('playwright')
;(async () => {
  const b = await webkit.launch()
  try {
    const p = await b.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    p.on('pageerror', console.error)
    p.on('console', (x) => x.type() === 'error' && console.error(x.text()))
    await p.goto('http://localhost:3000')
    await p.waitForTimeout(700)
    console.log(
      await p.evaluate(() => [
        navigator.userAgent,
        document.querySelector('#guide').textContent,
        !!document.querySelector('canvas').getContext('webgl2'),
      ]),
    )
    await p.screenshot({ path: '/tmp/webkit.png' })
    await p.tap('#sound')
    for (let i = Number(process.env.FROM || 1); i <= 12; i++) {
      await p.tap('nav button:nth-child(' + i + ')')
      await p.waitForSelector('nav button:nth-child(' + i + ')[aria-current=true]')
      await p.waitForTimeout(1250)
      await p.screenshot({ path: '/tmp/webkit' + i + '.png' })
      await p.touchscreen.tap(182, 420)
      await p.waitForTimeout(420)
      console.log(
        await p.evaluate(() => [
          document.querySelector('h1').textContent,
          document.querySelector('canvas').getContext('webgl2')?.getError(),
          document.querySelector('#state').textContent,
        ]),
      )
    }
  } finally {
    await b.close()
  }
})()
