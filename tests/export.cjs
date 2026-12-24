const { chromium } = require('playwright'),
  assert = require('node:assert/strict')
;(async () => {
  const b = await chromium.launch({ channel: 'chrome' })
  try {
    const p = await b.newPage()
    p.setDefaultTimeout(3500)
    let http = 0
    p.on('request', (r) => {
      if (r.url().startsWith('http')) http++
    })
    await p.goto(require('url').pathToFileURL('demo.html').href)
    const click = (name) => p.getByRole('button', { name, exact: true }).click()
    await p.click('.complete-example')
    await click('出力プレビュー')
    for (const width of [320, 390, 472, 1280]) {
      await p.setViewportSize({ width, height: 844 })
      await p.waitForFunction(() => {
        const dialog = document.querySelector('.preview[open]')
        if (!dialog || dialog.scrollWidth > dialog.clientWidth) return false
        const proof = dialog.querySelector('.proof').getBoundingClientRect()
        const buttons = [...dialog.querySelectorAll('button')]
        return (
          [...dialog.querySelectorAll('.proof-page')].every((page) => {
            const r = page.getBoundingClientRect()
            return r.left >= proof.left && r.right <= proof.right && r.bottom <= proof.bottom + 1
          }) &&
          buttons.every(
            (b) => b.scrollWidth <= b.clientWidth && b.offsetTop === buttons[0].offsetTop,
          )
        )
      })
    }
    const pages = await p.locator('.proof-page').count()
    assert(pages > 0)
    assert.equal(await p.locator('.proof-tools span').innerText(), '全' + pages + 'ページ')
    await click('編集に戻る')
    await click('出力プレビュー')
    assert.equal(await p.locator('.proof-page').count(), pages)
    assert.equal(await p.locator('.proof h1').innerText(), '前任者のExcelを引き継ぐ技術')
    const [dl] = await Promise.all([p.waitForEvent('download'), click('Word保存')])
    // 無圧縮のWord文書に、元の企画の表とタイトルが一度だけ含まれることを確認する。
    const word = require('node:fs').readFileSync(await dl.path(), 'utf8')
    assert.equal(word.split('<w:tbl>').length - 1, await p.locator('.proof table').count())
    assert(word.includes('<w:tbl>'))
    assert.equal(word.split('前任者のExcelを引き継ぐ技術').length - 1, 1)
    await dl.saveAs(process.env.TEMP + '/notebook-export-test.docx')
    await p.pdf({ path: process.env.TEMP + '/notebook-export-test.pdf', preferCSSPageSize: true })
    await click('編集に戻る')
    await click('複製')
    assert.equal(await p.inputValue('select.stage'), 'ドラフト')
    assert.equal(await p.locator('.bubble').count(), 0)
    assert.equal(await p.inputValue('[name=submittedOn]'), '')
    await p.fill('[name=title]', 'Copy Test')
    const url = p.url()
    p.once('dialog', (d) => d.dismiss())
    await click('削除')
    assert.equal(p.url(), url)
    p.once('dialog', (d) => d.accept())
    await click('削除')
    assert.equal(await p.getByText('Copy Test').count(), 0)
    await p.reload()
    await p.click('.filters button')
    await click('復元')
    assert.equal(await p.inputValue('[name=title]'), 'Copy Test')
    await click('ホーム')
    await p.click('.complete-example')
    assert.equal(await p.inputValue('[name=title]'), '前任者のExcelを引き継ぐ技術')
    assert.equal(http, 0)
    console.log('PASS')
  } finally {
    await b.close()
  }
})()
