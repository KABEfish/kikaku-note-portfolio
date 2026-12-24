const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
;(async () => {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(4000)
    const url = 'http://127.0.0.1:5173/'
    let calls = 0,
      release
    const wait = new Promise((r) => (release = r))
    await page.route(url + '**', async (route) => {
      if (route.request().url() === url)
        return route.fulfill({
          contentType: 'text/html',
          body: fs.readFileSync('demo.html', 'utf8').replace('<html ', '<html data-ai="on" '),
        })
      if (!route.request().url().endsWith('/api/draft')) return route.abort()
      calls++
      if (calls === 1) await wait
      if (calls === 2) return route.fulfill({ status: 502 })
      if (calls === 3)
        return route.fulfill({
          json: {
            answer: '不正な応答',
            drafts: [
              { key: 'overview', value: '部分更新しない' },
              { key: 'unknown', value: 'x' },
            ],
            suggestions: [],
            question: null,
          },
        })
      return route.fulfill({
        json: {
          answer: 'OK',
          drafts: [
            { key: 'title', value: 'AI' },
            { key: 'copy', value: 'AIコピー' },
            { key: 'overview', value: 'Summary' },
          ],
          suggestions: [],
          question: null,
        },
      })
    })
    await page.goto(url)
    await page.fill('form textarea', 'Excel')
    await page.dispatchEvent('form textarea', 'keydown', {
      key: 'Enter',
      ctrlKey: true,
      isComposing: true,
    })
    assert.equal(await page.locator('.home').count(), 1)
    await page.click('form button')
    await page.getByText('生成中・編集は一時停止中').waitFor()
    assert.equal(await page.locator('form textarea').count(), 0)
    assert(!(await page.isEditable('[name=title]')))
    assert(await page.isDisabled('select.stage'))
    assert(await page.getByRole('button', { name: '版を保存' }).isDisabled())
    assert.equal(
      await page
        .locator(
          '.paper :is(input,textarea):read-write,.paper select:enabled,.paper .add:enabled,.paper [data-rate]:enabled',
        )
        .count(),
      0,
    )
    await page.click('[data-expand="1"]')
    assert.equal(await page.locator('.paper details[open]').count(), 8)
    await page.click('.brand')
    await page.locator('.home .item').first().click()
    assert(!(await page.isEditable('[name=title]')))
    await page.click('.brand')
    await page.fill('.home textarea', '次の企画を準備中')
    assert(await page.isDisabled('.home form button'))
    release()
    await page.waitForSelector('.home form button:enabled')
    assert.equal(await page.inputValue('.home textarea'), '次の企画を準備中')
    await page.locator('.home .item').first().click()
    await page.waitForSelector('form textarea')
    assert.equal(await page.inputValue('[name=title]'), 'AI')
    assert(await page.isEditable('[name=title]'))
    assert(await page.isEnabled('select.stage'))
    await page.fill('[name=title]', 'Manual')
    await page.fill('[name=copy]', '')
    assert.equal(await page.inputValue('[name=overview]'), 'Summary')
    await page.fill('form textarea', 'Next')
    await page.click('form button')
    await page.waitForSelector('form button[type=button]')
    assert(await page.isEditable('[name=title]'))
    await page.click('form button[type=button]')
    await page.getByText(/DRAFT_INVALID/).waitFor()
    assert.equal(await page.inputValue('[name=overview]'), 'Summary')
    assert.equal(await page.locator('.bubble').count(), 3)
    await page.click('form button[type=button]')
    await page.waitForSelector('form textarea')
    await page.reload()
    assert.equal(await page.locator('.bubble').count(), 4)
    assert.equal(await page.inputValue('[name=title]'), 'Manual')
    assert.equal(await page.inputValue('[name=copy]'), '')
    await page.getByText(/1行コピーの代案/).waitFor()
    assert.equal(calls, 4)
    console.log('Chrome mock: edit, retry, restore passed')
  } finally {
    await browser.close()
  }
})()
