const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const url = process.env.URL || 'http://localhost:3000/'
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.BROWSER || '/usr/bin/chromium',
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
  })
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 720 } })
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push([r.status(), r.url()])
    })
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    for (const [i, slug] of ['jelly', 'ink', 'paper', 'film', 'clay', 'ferro'].entries()) {
      await page.goto(url + '#' + slug)
      await page.waitForSelector('main[data-material="' + slug + '"]')
      await page.waitForTimeout(950)
      const result = await page.evaluate(() => {
        const rect = (s) => document.querySelector(s).getBoundingClientRect()
        return [
          document.querySelector('h1').textContent,
          document.querySelector('#number').textContent,
          rect('h1').right < rect('nav').left,
          document.querySelector('canvas').getContext('webgl2').getError(),
        ]
      })
      console.log(slug, result)
      assert.equal(result[1], String(7 + i).padStart(2, '0'))
      assert.equal(result[2], true)
      assert.equal(result[3], 0)
      await page.screenshot({ path: '/tmp/link-' + slug + '.png' })
      await page.mouse.move(540, 350)
      await page.mouse.down()
      await page.mouse.move(705, 378, { steps: 5 })
      await page.mouse.up()
    }
    await page.keyboard.press('ArrowRight')
    await page.waitForSelector('main[data-material="silk"]')
    await page.setViewportSize({ width: 375, height: 812 })
    await page.click('#menu')
    await page.click('#list button:last-child')
    await page.waitForSelector('main[data-material="ferro"]')
    await page.click('#menu')
    await page.click('#close')
    console.log('Wraparound and narrow menu OK', errors)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
})()
