const { chromium } = require('playwright'),
  assert = require('node:assert/strict')
;(async () => {
  const b = await chromium.launch({ channel: 'chrome' })
  try {
    const p = await b.newPage({ viewport: { width: 1360, height: 900 } })
    p.setDefaultTimeout(3000)
    await p.goto(require('url').pathToFileURL('demo.html').href)
    const open = async () => {
      await p.click('.complete-example')
      await p.click('[data-group="5"] summary')
    }
    await open()
    const box = p.locator('[data-record=chapters]')
    const read = () => box.locator('input').evaluateAll((xs) => xs.map((x) => x.value))
    const orig = await read()
    assert.equal(orig.length, 6)
    const content = box.locator('textarea')
    await content.first().fill('移動する章の内容')
    await box.locator('.compact-toggle').click()
    await box.evaluate((e) => e.scrollIntoView({ block: 'start' }))
    const drag = async (i, j) => {
      const a = await box.locator('.grip').nth(i).boundingBox(),
        z = await box.locator('.grip').nth(j).boundingBox()
      await p.mouse.move(a.x + 15, a.y + 15)
      await p.mouse.down()
      await p.mouse.move(z.x + 15, z.y + 15, { steps: 12 })
      await p.waitForTimeout(80)
      await p.mouse.up()
    }
    await drag(0, 2)
    assert.deepEqual(await read(), [orig[1], orig[2], orig[0], ...orig.slice(3)])
    assert.equal(await content.nth(2).inputValue(), '移動する章の内容')
    await box.locator('.up').nth(2).click()
    await p.reload()
    await p.click('[data-group="5"] summary')
    assert.equal((await read())[1], orig[0])
    assert.equal(await content.nth(1).inputValue(), '移動する章の内容')
    await p.getByRole('button', { name: '出力プレビュー', exact: true }).click()
    assert((await p.innerText('.proof')).includes('第2章　' + orig[0]))
    await p.keyboard.press('Escape')
    p.once('dialog', (d) => d.accept())
    await box.locator('[data-remove]').first().click()
    assert.equal(await box.locator('legend').last().innerText(), '第5章')
    console.log('PASS')
  } finally {
    await b.close()
  }
})()
