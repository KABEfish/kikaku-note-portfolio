const { chromium } = require('playwright'),
  assert = require('node:assert/strict')
;(async () => {
  const b = await chromium.launch({ channel: 'chrome' })
  try {
    const p = await b.newPage()
    p.setDefaultTimeout(3000)
    const url =
      require('url').pathToFileURL('demo.html').href + '?mock#/proposals/sample-full-excel-v1'
    for (const tab of ['history', 'preview']) {
      await p.goto(url + '/' + tab)
      await p.reload()
      const popup = p.locator('dialog[open]')
      await popup.waitFor()
      const r = await popup.boundingBox()
      await p.mouse.click(r.x + 10, r.y + 20)
      assert(await popup.isVisible())
      await p.mouse.move(r.x + 20, r.y + 100)
      await p.mouse.down()
      await p.mouse.move(3, 3)
      await p.mouse.up()
      assert(await popup.isVisible())
      await p.mouse.click(3, 3)
      await p.waitForURL(url)
      assert.equal(await popup.count(), 0)
      const draft = p.locator('form textarea')
      const input = await draft.elementHandle()
      const editor = await p.locator('.paper [name=title]').elementHandle()
      await draft.fill('未送信の文章を残す')
      const trigger = p.getByRole('button', {
        name: tab === 'history' ? '変更履歴' : '出力プレビュー',
        exact: true,
      })
      await trigger.click()
      await popup.waitFor()
      assert.equal(await p.locator('body > dialog').count(), 1)
      assert.equal(p.url(), url + '/' + tab)
      assert(!JSON.stringify(await p.evaluate(() => history.state)).includes('未送信の文章'))
      await p.goBack()
      await popup.waitFor({ state: 'hidden' })
      assert.equal(p.url(), url)
      assert.equal(await p.locator('dialog').count(), 0)
      assert(await trigger.evaluate((el) => document.activeElement === el))
      assert.equal(await draft.inputValue(), '未送信の文章を残す')
      await p.goForward()
      await popup.waitFor()
      assert.equal(await popup.count(), 1)
      await p.keyboard.press('Escape')
      await p.waitForURL(url)
      assert.equal(await draft.inputValue(), '未送信の文章を残す')
      assert(await input.evaluate((el) => el === document.querySelector('form textarea')))
      assert(await editor.evaluate((el) => el === document.querySelector('.paper [name=title]')))
      console.log(tab, 'PASS')
    }
  } finally {
    await b.close()
  }
})()
