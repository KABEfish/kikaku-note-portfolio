const { chromium } = require('playwright')
const assert = require('node:assert/strict')
;(async () => {
  const b = await chromium.launch({ channel: 'chrome' })
  try {
    const p = await b.newPage()
    p.setDefaultTimeout(3500)
    await p.goto(require('url').pathToFileURL('demo.html').href)
    await p.evaluate(() => {
      const values = { title: 'Legacy', editor: 'A', pages: 0, chapters: '第1章　導入\n旧データ' }
      localStorage.setItem(
        'editor-studio-v1',
        JSON.stringify([
          {
            id: '11111111-1111-4111-8111-111111111111',
            chat: [],
            updated: Date.now(),
            ...values,
            versions: [{ values, label: '旧版', pos: 0, time: Date.now() }],
          },
        ]),
      )
    })
    await p.reload()
    const click = (name) => p.getByRole('button', { name, exact: true }).click()
    await p.click('[data-go="11111111-1111-4111-8111-111111111111"]')
    assert.equal(await p.locator('.paper details[open]').count(), 3)
    await click('すべて折りたたむ')
    assert.equal(await p.locator('.paper details[open]').count(), 0)
    await click('すべて展開')
    assert.equal(await p.locator('.paper details[open]').count(), 8)
    assert.equal(await p.inputValue('[name="chapters.0.content"]'), '旧データ')
    assert(await p.getByRole('button', { name: '版を保存' }).isDisabled())
    await p.fill('[name=pages]', '1')
    await click('変更履歴')
    const pages = p.locator('.diff section').filter({ hasText: 'ページ数' })
    assert.equal(await pages.locator('small').innerText(), '変更')
    await p.keyboard.press('Escape')
    await p.locator('dialog.versions').waitFor({ state: 'detached' })
    for (const name of ['authors', 'comparables', 'chapters']) {
      for (let i = 0; i < 2; i++) await p.click('[data-record=' + name + '] .add')
    }
    await p.fill('[name="authors.1.name"]', '著者B')
    await p.fill('[name="comparables.0.sales"]', '0')
    await p.fill('[name="comparables.0.title"]', '類書A')
    await p.fill('[name="chapters.2.title"]', '最終章')
    await p.selectOption('[name=genre]', 'IT')
    await p.fill('[name=priceBase]', '2000')
    const custom = { format: 'A5変型判', colors: '本文2色＋口絵4色', binding: 'フランス装' }
    for (const [k, v] of Object.entries(custom)) {
      await p.selectOption('select[name=' + k + ']', 'other')
      await p.fill('input[name=' + k + ']', v)
    }
    await p.fill('[name=financialPlan]', '見積もり待ち')
    await click('版を保存')
    await p.reload()
    await click('出力プレビュー')
    const proof = await p.innerText('.proof')
    for (const x of [
      '旧データ',
      '著者B',
      '類書A',
      '実売部数　0',
      '最終章',
      '2,000円',
      '見積もり待ち',
      ...Object.values(custom),
    ])
      assert(proof.includes(x), x)
    await p.emulateMedia({ media: 'print' })
    for (const v of Object.values(custom)) assert((await p.innerText('.basic-table')).includes(v))
    await p.emulateMedia({ media: 'screen' })
    await p.keyboard.press('Escape')
    await click('変更履歴')
    assert((await p.innerText('.diff')).includes('著者B'))
    p.once('dialog', (d) => d.accept())
    await click('第1版を復元')
    await click('すべて展開')
    assert.equal(await p.locator('[data-record=authors] fieldset').count(), 0)
    assert.equal(await p.inputValue('[name="chapters.0.content"]'), '旧データ')
    await p.setViewportSize({ width: 390, height: 844 })
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    console.log('PASS: accordion, records, preview, legacy restore, mobile width')
  } finally {
    await b.close()
  }
})()
