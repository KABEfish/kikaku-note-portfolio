const { chromium } = require('playwright'),
  assert = require('node:assert/strict')
;(async () => {
  const b = await chromium.launch({ channel: 'chrome' })
  try {
    const p = await b.newPage()
    p.setDefaultTimeout(3500)
    let n = 0
    p.on('request', (r) => {
      if (r.url().startsWith('http')) n++
    })
    await p.goto(require('url').pathToFileURL('demo.html').href)
    await p.click('.long-example')
    assert.equal(await p.locator('.bubble').count(), 40)
    await p.click('[data-expand="1"]')
    for (const [width, height] of [
      [1440, 900],
      [1024, 768],
      [800, 600],
    ]) {
      await p.setViewportSize({ width, height })
      const result = await p.evaluate(() => {
        const $ = (s) => document.querySelector(s),
          l = $('.thread'),
          r = $('.paper')
        l.scrollTop = 0
        r.scrollTop = 300
        const a = $('form button').getBoundingClientRect(),
          t = $('#status').getBoundingClientRect()
        $('.jump').click()
        return [
          l.clientHeight,
          r.scrollTop,
          l.scrollHeight - l.clientHeight - l.scrollTop,
          a.bottom,
          t.top,
          document.documentElement.scrollHeight,
        ]
      })
      console.log(width, result)
      assert(
        result[0] > 60 &&
          result[1] === 300 &&
          result[2] < 2 &&
          result[3] <= height &&
          result[4] >= 0 &&
          result[5] <= height,
      )
    }
    await p.fill('form textarea', 'test')
    await p.click('form button')
    await p.waitForSelector('form textarea')
    assert.equal(await p.locator('.bubble').count(), 42)
    assert.equal(await p.locator('.paper').evaluate((e) => e.scrollTop), 300)
    await p.setViewportSize({ width: 390, height: 844 })
    const field = p.getByRole('textbox', { name: '企画の相談' })
    await field.fill('スマホからの相談')
    const memo = p.getByRole('tab', { name: '対話メモ' })
    const paper = p.getByRole('tab', { name: /企画書/ })
    const top = (selector) => p.locator(selector).evaluate((el) => el.scrollTop)
    await p.locator('.thread').evaluate((el) => (el.scrollTop = 120))
    await memo.press('ArrowRight')
    assert.equal(await paper.getAttribute('aria-selected'), 'true')
    assert(await paper.evaluate((el) => el === document.activeElement))
    await p.locator('.paper').evaluate((el) => (el.scrollTop = 360))
    await paper.press('ArrowLeft')
    assert(await memo.evaluate((el) => el === document.activeElement))
    assert.equal(await top('.thread'), 120)
    await paper.click()
    assert.equal(await top('.paper'), 360)
    await memo.click()
    assert.equal(await field.inputValue(), 'スマホからの相談')
    await field.press('Control+Enter')
    await p.getByText('草案を検討中…').waitFor()
    assert.equal(await field.count(), 0)
    await paper.click()
    await p.locator('.thread .bubble').nth(43).waitFor({ state: 'attached' })
    assert.equal(await paper.getAttribute('aria-selected'), 'true')
    await memo.click()
    await field.waitFor()
    assert.equal(await p.locator('.bubble').count(), 44)
    assert.equal(await field.inputValue(), '')
    assert.equal(await paper.innerText(), '企画書')
    await paper.click()
    assert.equal(await top('.paper'), 360)
    await p.setViewportSize({ width: 1280, height: 844 })
    await p.click('.brand')
    await p.click('.complete-example')
    await p.setViewportSize({ width: 390, height: 844 })
    assert.equal(await memo.getAttribute('aria-selected'), 'true')
    assert.equal(await top('.paper'), 0)
    await field.fill('到達点を追加')
    await field.press('Control+Enter')
    await p.getByRole('tab', { name: '企画書 ・ 更新あり' }).waitFor()
    await memo.click()
    assert.match(await paper.innerText(), /更新あり/)
    await paper.click()
    assert.equal(await paper.innerText(), '企画書')
    await memo.click()
    assert.equal(await paper.innerText(), '企画書')
    assert.equal(n, 0)
  } finally {
    await b.close()
  }
})()
