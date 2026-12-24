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
    await p.click('.complete-example')
    await p.click('[data-expand="1"]')
    assert.deepEqual((await p.locator('.paper summary').allTextContents()).slice(3, 5), [
      '03著者情報',
      '04市場・競合分析',
    ])
    const fields = await p
      .locator('article input,article textarea,article select')
      .evaluateAll((a) => a.map((e) => [e.name, e.value]))
    assert.deepEqual(
      fields.filter((x) => !x[1]),
      [],
    )
    assert.equal(await p.inputValue('[name=priceTaxIncluded]'), '2200')
    console.log(fields.length)
    await p.getByRole('button', { name: '出力プレビュー', exact: true }).click()
    for (const media of ['screen', 'print']) {
      await p.emulateMedia({ media })
      const text = await p.innerText('.proof')
      const pages = p.locator('.proof-page')
      assert.equal(await pages.count(), 2)
      assert.equal(await pages.nth(1).locator('h2').first().textContent(), '04市場・競合分析')
      assert.deepEqual(await pages.locator('footer').allTextContents(), ['1', '2'])
      assert(
        await pages
          .locator('.proof-page-body')
          .evaluateAll((bodies) =>
            bodies.every(
              (body) =>
                body.scrollWidth <= body.clientWidth && body.scrollHeight <= body.clientHeight,
            ),
          ),
      )
      assert.deepEqual((await p.locator('.proof h2').allTextContents()).slice(2, 4), [
        '03著者情報',
        '04市場・競合分析',
      ])
      const rows = await p
        .locator('.basic-table tr')
        .evaluateAll((rs) => rs.map((r) => Array.from(r.cells, (c) => c.textContent)))
      assert.equal(rows.length, 6)
      assert(rows.every((r) => r.length === 4))
      assert.deepEqual(rows[5], ['本体価格', '2,000円', '定価（税込）', '2,200円（税率10%）'])
      for (const expected of [
        '2026/12/16',
        '2027/9/10',
        '2025/4',
        '2,000円',
        '2,200円',
        '1,980円',
        '2,090円',
        '10%',
        '3,000部',
      ])
        assert(text.includes(expected), expected)
    }
    console.log(await p.locator('.proof section').count(), n)
  } finally {
    await b.close()
  }
})()
