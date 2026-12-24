const { chromium } = require('playwright'),
  assert = require('node:assert/strict')
;(async () => {
  const b = await chromium.launch({ channel: 'chrome' })
  try {
    const p = await b.newPage()
    p.setDefaultTimeout(3000)
    p.on('pageerror', console.error)
    let http = 0
    p.on('request', (r) => {
      if (r.url().startsWith('http')) http++
    })
    await p.goto(require('url').pathToFileURL('demo.html').href)
    const click = (name) => p.getByRole('button', { name, exact: true }).first().click()
    for (let i = 0; i < 3; i++) {
      await p.locator('.trials .push').nth(i).click()
      assert.match(await p.innerText('#status'), /第3版/)
      await click('ホーム')
    }
    await click('最初から')
    await p.waitForSelector('form textarea')
    for (const name of ['読者を絞る', 'コピー変更', '相談のみ', 'コピー変更', 'タイトル変更']) {
      await click(name)
      await p.click('form button')
      await p.waitForSelector('form textarea')
      console.log(name, await p.innerText('#status'))
    }
    assert.match(await p.innerText('#status'), /第4版/)
    console.log('http', http)
  } finally {
    await b.close()
  }
})()
