const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { pathToFileURL } = require('node:url')
const { join } = require('node:path')
const fs = require('node:fs')

async function rehearse() {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const p = await browser.newPage({ offline: true, viewport: { width: 1280, height: 800 } })
    const requests = [],
      errors = []
    p.on('request', (r) => {
      if (/^https?:/.test(r.url())) requests.push(r.url())
    })
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(8000)
    const click = (name) => p.getByRole('button', { name, exact: true }).click()
    const field = p.locator('[name=title]')
    const title = '月末3日で引き継ぐExcelの検算術'
    const example = async (name) => {
      await click(name)
      await click('送信 ↗')
      await p.locator('form textarea').waitFor()
    }
    await p.goto(pathToFileURL('demo.html').href)
    await p.getByRole('button', { name: '最初から', exact: true }).first().click()
    await p.locator('form textarea').waitFor()
    await example('読者を絞る')
    assert.match(await p.innerText('#status'), /第2版/)
    await field.fill(title)
    await click('版を保存')
    await example('タイトル変更')
    const answer = await p.locator('.bubble.reply').last().innerText()
    assert.match(answer, /現在の入力を保持。タイトルの代案/)
    assert.doesNotMatch(answer, /反映しました/)
    await example('相談のみ')
    assert.match(await p.innerText('#status'), /第3版/)
    await click('企画一覧')
    await p.reload()
    await click(title)
    assert.equal(await field.inputValue(), title)
    await click('出力プレビュー')
    assert.equal(await p.locator('.proof h1').innerText(), title)
    const [download] = await Promise.all([p.waitForEvent('download'), click('Word保存')])
    const pdf = await p.pdf({ preferCSSPageSize: true })
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-')
    assert.equal(
      fs
        .readFileSync(await download.path())
        .subarray(0, 2)
        .toString(),
      'PK',
    )
    assert.deepEqual(errors, [])
    assert.deepEqual(requests, [])
    if (process.env.REHEARSAL_DIR) {
      const dir = process.env.REHEARSAL_DIR
      fs.mkdirSync(dir, { recursive: true })
      fs.copyFileSync('demo.html', join(dir, 'demo.html'))
      fs.writeFileSync(join(dir, title + '.pdf'), pdf)
      await download.saveAs(join(dir, title + '.docx'))
    }
    console.log('PASS offline rehearsal, manual protection, reopen, Word/PDF, zero HTTP')
  } finally {
    await browser.close()
  }
}
rehearse().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
