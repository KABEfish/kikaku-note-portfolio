const { chromium } = require('playwright'),
  assert = require('node:assert/strict')
;(async () => {
  const b = await chromium.launch({ channel: 'chrome' })
  try {
    const p = await b.newPage()
    p.setDefaultTimeout(3500)
    await p.goto(require('url').pathToFileURL('demo.html').href)
    const click = (name) => p.getByRole('button', { name, exact: true }).click()
    await p.fill('form textarea', 'Excel')
    await p.click('form button')
    await p.waitForSelector('form textarea')
    const stage = p.locator('select.stage')
    assert.equal(await stage.inputValue(), 'ドラフト')
    await p.evaluate(() => {
      const original = Storage.prototype.setItem
      Storage.prototype.setItem = function () {
        Storage.prototype.setItem = original
        throw new DOMException('test', 'QuotaExceededError')
      }
    })
    p.once('dialog', (d) => d.accept())
    await stage.selectOption('会議提出')
    await p
      .locator('#status')
      .getByText(/未保存/)
      .waitFor()
    assert.equal(await stage.inputValue(), 'ドラフト')
    assert.equal(await stage.getAttribute('data-stage'), 'ドラフト')
    for (const s of ['会議提出', '企画OK', '企画NG', '書籍化中止', '書籍化']) {
      await stage.selectOption(s)
      assert(await p.getByText('版を保存', { exact: true }).isDisabled())
    }
    await p.fill('[name=title]', 'New')
    await p.fill('form textarea', '未送信の相談')
    const input = await p.locator('form textarea').elementHandle()
    await p.setViewportSize({ width: 390, height: 844 })
    const toggle = p.getByRole('button', { name: '企画の操作' })
    await click('企画の操作')
    await click('版を保存')
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
    assert.match(await p.innerText('#status'), /第2版/)
    assert(await input.evaluate((el) => el.isConnected && el.value === '未送信の相談'))
    await click('企画の操作')
    assert(await p.getByRole('button', { name: '版を保存' }).isDisabled())
    await click('変更履歴')
    await p.setViewportSize({ width: 1280, height: 720 })
    p.once('dialog', (d) => d.accept())
    await click('第1版を復元')
    assert.equal(await stage.inputValue(), '書籍化')
    await click('ホーム')
    assert.equal(await p.locator('.item .stage').first().innerText(), '書籍化')
    await p.reload()
    assert.equal(await p.locator('.item .stage').first().innerText(), '書籍化')
    await click('企画一覧')
    for (const [code, name] of Object.entries({
      draft: 'ドラフト',
      submitted: '会議提出',
      approved: '企画OK',
      rejected: '企画NG',
      published: '書籍化',
      cancelled: '書籍化中止',
    })) {
      await p.selectOption('.filters select', name)
      await p.waitForURL((url) => url.hash.includes('status=' + code), { timeout: 5000 })
      await p.reload()
      assert.equal(await p.inputValue('.filters select'), name)
    }
    await p.selectOption('.filters select', '書籍化')
    assert.equal(await p.locator('tbody .stage').count(), 1)
    await p.fill('.filters input', 'Excel')
    assert.equal(await p.innerText('tbody .stage'), '書籍化')
    await p.click('tbody button')
    assert.equal(await stage.inputValue(), '書籍化')
    console.log('PASS')
  } finally {
    await b.close()
  }
})()
