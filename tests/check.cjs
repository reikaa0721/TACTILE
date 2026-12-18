// Real CDP touch streams, native mouse, modal and WebGL lifecycle checks.
const { chromium } = require('playwright'),
  assert = require('node:assert/strict')
const url = process.env.URL || 'http://localhost:3000'
const errors = []
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.BROWSER || '/usr/bin/chromium',
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
  })
  try {
    const page = async (mobile = false) => {
      const p = await b.newPage({
        viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 768 },
        hasTouch: mobile,
        isMobile: mobile,
      })
      p.on('pageerror', (e) => errors.push(String(e)))
      p.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text())
      })
      return p
    }
    const select = async (p, i) => {
      await p.click('nav button:nth-child(' + i + ')')
      await p.waitForSelector('nav button:nth-child(' + i + ')[aria-current=true]')
      await p.waitForTimeout(880)
      assert.equal(
        await p.evaluate(() => document.querySelector('canvas').getContext('webgl2').getError()),
        0,
      )
    }
    const p = await page(true)
    const cdp = await p.context().newCDPSession(p)
    const send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts })
    await p.goto(url)
    await p.tap('#sound')
    await p.waitForSelector('#sound[aria-pressed=true]')
    for (let i = 1; i <= 12; i++) {
      await select(p, i)
      await p.mouse.move(0, 0)
      await p.screenshot({ path: '/tmp/mobile' + i + '.png' })
      for (let j = 0; j < 9; j++) {
        const pts = [
          { id: 1, x: 85 + 12 * j, y: 470 - 18 * j, force: 0.42 },
          { id: 2, x: 302 - 8 * j, y: 330 + 22 * j, force: 0.8 },
        ]
        await send(j ? 'touchMove' : 'touchStart', pts)
        if (!j) assert.equal(await p.locator('.finger').count(), 2)
      }
      await send('touchEnd', [])
      await p.waitForTimeout(140)
      assert.equal(await p.locator('.finger').count(), 0)
      console.log('Two contacts OK', i)
    }
    await send('touchStart', [{ x: 161, y: 332, id: 1 }])
    await send('touchCancel', [])
    assert.equal(await p.locator('.finger').count(), 0)
    await p.tap('#menu')
    await p.waitForSelector('dialog[open]')
    await p.tap('#close')
    await p.setViewportSize({ width: 844, height: 390 })
    await p.waitForTimeout(450)
    await p.screenshot({ path: '/tmp/landscape.png' })
    await p.reload()
    let storage = await p.evaluate(() =>
      Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage[k].length])),
    )
    console.log('After reload', storage)
    assert.equal(Object.keys(storage).length, 6)
    await p.setViewportSize({ width: 390, height: 844 })
    for (const i of [3, 4, 5, 6, 9, 11]) {
      await select(p, i)
      await p.screenshot({ path: '/tmp/restore' + i + '.png' })
      await p.tap('#reset')
    }
    await p.close()
    const desktop = await page()
    await desktop.goto(url)
    await desktop.waitForSelector('nav [aria-current=true]')
    await desktop.waitForTimeout(1200)
    await desktop.screenshot({ path: '/tmp/desktop1.png' })
    await desktop.click('#menu')
    await desktop.waitForTimeout(400)
    await desktop.screenshot({ path: '/tmp/index.png' })
    await desktop.keyboard.press('Escape')
    for (let i = 1; i <= 12; i++) {
      await select(desktop, i)
      await desktop.mouse.move(10, 15)
      await desktop.waitForTimeout(400)
      if (i !== 1) await desktop.screenshot({ path: '/tmp/desktop' + i + '.png' })
      await desktop.mouse.move(480, 392)
      await desktop.mouse.down()
      await desktop.mouse.move(800, 325, { steps: 12 })
      if (i > 6) await desktop.screenshot({ path: '/tmp/interact' + i + '.png' })
      await desktop.mouse.up()
      await desktop.click('#lens')
      await desktop.fill('#range', '100')
      await desktop.click('#blend')
      await desktop.fill('#range', '75')
      await desktop.waitForTimeout(400)
      console.log('Mouse and tools OK', i, await desktop.locator('output').innerText())
    }
    await desktop.evaluate(() => {
      for (let i = 0; i < 13; i++) document.querySelector('#next').click()
    })
    await desktop.waitForSelector('nav button:first-child[aria-current=true]')
    await desktop.evaluate(() => {
      const ext = document
        .querySelector('canvas')
        .getContext('webgl2')
        .getExtension('WEBGL_lose_context')
      window.restored = false
      document
        .querySelector('canvas')
        .addEventListener('webglcontextrestored', () => (window.restored = true))
      ext.loseContext()
      setTimeout(() => ext.restoreContext(), 500)
    })
    await desktop.waitForFunction(() => window.restored)
    await desktop.waitForTimeout(500)
    await select(desktop, 2)
    console.log('Rapid cycling and context recovery OK')
    await desktop.close()
    const lite = await page()
    await lite.addInitScript(() => {
      const fn = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (k, ...rest) {
        return k === 'webgl2' ? null : fn.call(this, k, ...rest)
      }
    })
    await lite.goto(url)
    await lite.waitForSelector('nav [aria-current=true]')
    await lite.click('#next')
    await lite.waitForSelector('nav button:nth-child(2)[aria-current=true]')
    await lite.mouse.move(600, 360)
    await lite.mouse.down()
    await lite.waitForTimeout(500)
    await lite.screenshot({ path: '/tmp/lite.png' })
    console.log('Fallback OK')
    assert.deepEqual(errors, [])
  } finally {
    console.log(errors)
    await b.close()
  }
})()
