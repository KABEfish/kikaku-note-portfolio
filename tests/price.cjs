const { chromium } = require('playwright'),
  assert = require('node:assert/strict')
;(async () => {
  const b = await chromium.launch({ channel: 'chrome' })
  try {
    const p = await b.newPage()
    p.setDefaultTimeout(3000)
    await p.goto(require('url').pathToFileURL('demo.html').href)
    await p.click('[data-go=sample-history-0]')
    const base = p.locator('[name=priceBase]'),
      rate = p.locator('[name=taxRate]'),
      total = p.locator('[name=priceTaxIncluded]')
    const check = async (v) => assert.equal(await total.inputValue(), v)
    assert.equal(await rate.inputValue(), '10')
    assert(!(await total.isEditable()))
    await check('')
    await base.fill('2000')
    await check('2200')
    await p.getByText('版を保存', { exact: true }).click()
    await p.click('[data-rate="1"]')
    assert.equal(await rate.inputValue(), '11')
    await rate.fill('8.25')
    await check('2165')
    await p.click('[data-rate="-1"]')
    assert.equal(await rate.inputValue(), '7.25')
    await rate.press('ArrowUp')
    assert.equal(await rate.inputValue(), '8.25')
    await rate.press('ArrowDown')
    await check('2145')
    await rate.fill('8')
    await check('2160')
    await base.fill('1999')
    await check('2158')
    await base.fill('0')
    await check('0')
    await base.fill('')
    await check('')
    await p.reload()
    assert.equal(await rate.inputValue(), '8')
    await p.getByText('変更履歴', { exact: true }).click()
    p.once('dialog', (d) => d.accept())
    await p.locator('.versions footer button').click()
    await check('2200')
    assert.equal(await rate.inputValue(), '10')
    // Reopen a pre-tax-rate proposal with a manually entered total.
    await p.evaluate(() => {
      const key = 'editor-studio-v1'
      const proposals = JSON.parse(localStorage.getItem(key))
      const old = proposals.find((item) => item.id === 'sample-history-0')
      delete old.taxRate
      old.priceBase = '2000'
      old.priceTaxIncluded = '2160'
      localStorage.setItem(key, JSON.stringify(proposals))
    })
    await p.reload()
    await check('2160')
    assert.equal(await rate.inputValue(), '')
    await rate.fill('10')
    await check('2200')
    console.log('PASS price')
  } finally {
    await b.close()
  }
})()
