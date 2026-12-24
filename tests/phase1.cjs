const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const { mkdtempSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { randomUUID } = require('node:crypto')

process.env.KIKAKU_DB = join(mkdtempSync(join(tmpdir(), 'phase1-')), 'test.sqlite')
process.env.MOCK_PORT = '5177'

;(async () => {
  const { server } = await import('../dev.mjs')
  let browser
  try {
    browser = await chromium.launch({ channel: 'chrome' })
    const context = await browser.newContext()
    const page = await context.newPage()
    page.setDefaultTimeout(5000)
    const openEvaluation = async () => {
      if (!page.url().includes('#/users/')) {
        assert.equal(await page.locator('nav').getByText('AI検証').count(), 0)
        await page.click('#my-profile')
      }
      const tools = page.locator('details').filter({ hasText: '開発者向け情報' })
      if (!(await tools.getByRole('button', { name: 'AI検証' }).isVisible()))
        await tools.locator('summary').click()
      await click('AI検証')
    }
    const click = (name) => page.getByRole('button', { name, exact: true }).click()
    const saved = () => page.locator('#db-state').waitFor({ state: 'hidden' })
    const submit = async (message) => {
      await page.fill('form textarea', message)
      await page.click('form button')
    }
    await page.goto('http://127.0.0.1:5177/?mock')
    await page.fill('[name=company]', 'publisher001')
    await click('次へ')
    const password = randomUUID()
    await page.fill('[name=password]', password)
    await page.fill('[name=confirm]', password)
    await click('作成して始める')
    await submit('Excel')
    await page.waitForSelector('form textarea')
    const title = page.locator('[name=title]')
    const copy = page.locator('[name=copy]')
    await title.fill('手動タイトル')
    await copy.fill('手動コピー')
    await copy.fill('')
    assert.equal(await title.inputValue(), '手動タイトル')
    assert.equal(await copy.inputValue(), '')

    await saved()
    const base = page.url()
    let fail = true
    await page.route('**/api/save', (route) =>
      fail ? route.fulfill({ status: 503, json: {} }) : route.continue(),
    )
    await title.fill('通信失敗後に保存')
    await page.getByRole('button', { name: '未保存・再試行' }).waitFor()
    await click('未保存の内容をコピー')
    const recovery = page.getByRole('dialog', { name: '未保存の内容をコピー' })
    const contents = recovery.getByLabel('未保存の企画データ')
    const backup = await contents.inputValue()
    assert(JSON.parse(backup).some((item) => item.title === '通信失敗後に保存'))
    assert(
      await contents.evaluate(
        (el) =>
          el.readOnly &&
          el === document.activeElement &&
          el.selectionStart === 0 &&
          el.selectionEnd === el.value.length,
      ),
    )
    await page.keyboard.press('Escape')
    await page
      .locator('dialog:has([aria-label="未保存の企画データ"])')
      .waitFor({ state: 'detached' })
    await click('未保存の内容をコピー')
    assert.equal(await contents.inputValue(), backup)
    await click('閉じる')
    await recovery.waitFor({ state: 'hidden' })
    assert.equal(await title.inputValue(), '通信失敗後に保存')
    // A 200 without a revision must not acknowledge or discard the pending edit.
    await page.route('**/api/save', (route) => route.fulfill({ json: {} }), { times: 1 })
    const invalid = page.waitForResponse('**/api/save')
    await click('未保存・再試行')
    assert.equal((await invalid).status(), 200)
    await click('未保存の内容をコピー')
    assert.equal(await contents.inputValue(), backup)
    await click('閉じる')
    await recovery.waitFor({ state: 'hidden' })
    fail = false
    await click('未保存・再試行')
    await saved()
    await page.reload()
    assert.equal(await title.inputValue(), '通信失敗後に保存')

    fail = true
    for (const operation of ['複製', '削除']) {
      const messages = []
      const dismiss = async (dialog) => {
        messages.push(dialog.message())
        await dialog.accept()
      }
      page.on('dialog', dismiss)
      if (operation === '複製')
        await page.route(
          '**/api/save',
          (route) => route.fulfill({ json: { rev: 1, share: { rev: -1 } } }),
          { times: 1 },
        )
      await click(operation)
      await page.waitForFunction(() => !document.querySelector('#root').inert)
      page.off('dialog', dismiss)
      assert(messages.some((message) => message.includes('保存できませんでした')))
      assert.equal(page.url(), base)
    }
    fail = false

    const second = await context.newPage()
    await page.route(
      '**/api/save',
      async (route) => {
        const candidate = route.request().postDataJSON().proposal
        if (candidate.chat.length === 4) {
          await second.goto(base)
          await second.fill('[name=title]', '別タブのタイトル')
          await second.locator('#db-state').waitFor({ state: 'hidden' })
        }
        await route.continue()
      },
      { times: 2 },
    )
    await submit('到達点を追加')
    await page.getByText(/他のタブで更新済み。読後の到達点の代案/).waitFor()
    assert.equal(await title.inputValue(), '別タブのタイトル')
    assert.equal(await page.inputValue('[name=outcome]'), '')
    await page.reload()
    await page.getByText(/他のタブで更新済み。読後の到達点の代案/).waitFor()

    await title.fill('競合したローカル入力')
    await saved()
    await second.fill('[name=title]', '別タブの未保存入力')
    await second.getByRole('button', { name: '未保存・他のタブで更新済み' }).waitFor()
    await second.getByRole('button', { name: '未保存の内容をコピー' }).click()
    assert.match(await second.getByLabel('未保存の企画データ').inputValue(), /別タブの未保存入力/)
    await page.reload()
    assert.equal(await title.inputValue(), '競合したローカル入力')
    await openEvaluation()
    await page.locator('.evaluation .examples button').first().click()
    await page.click('form button')
    await page.waitForSelector('form textarea')
    for (const name of ['相談のみ', '価格相談', '著者確認', '実売確認']) {
      await click(name)
      await page.click('form button')
      await page.waitForSelector('form textarea')
    }
    await openEvaluation()
    const panel = page.locator('.evaluation')
    assert.match(await panel.innerText(), /7回（成功 7回）/)
    const row = panel.locator('details').first()
    await row.locator('summary').click()
    assert.equal(await row.locator('input[type=number]').count(), 7)
    assert.equal(await row.locator('input[type=checkbox]').count(), 3)
    assert(await panel.getByRole('progressbar', { name: '個人の月間予算使用率' }).isVisible())
    const usage = await row.locator('p').first().innerText()
    const [, input, output, usd] = usage.match(/入力 (\d+) \/ 出力 (\d+) トークン\s+試算 \$(\S+)/)
    assert.equal(usd, ((input * 0.25 + output * 2) / 1000000).toFixed(6))
    for (const field of await row.locator('input[type=number]').all())
      await field.fill(await field.getAttribute('max'))
    const first = row.locator('input[type=number]').first()
    await first.fill('21')
    await click('評価を保存')
    assert(await first.evaluate((input) => input.validity.rangeOverflow))
    await first.fill('20')
    await row.locator('textarea').fill('確認済み')
    await click('評価を保存')
    await page.reload()
    await openEvaluation()
    await row.getByText(/100点・合格/).click()
    assert.equal(await row.locator('textarea').inputValue(), '確認済み')
    const savedEntry = await page.evaluate(() =>
      Object.keys(localStorage)
        .filter((key) => key.startsWith('ai-eval-v1:'))
        .map((key) => JSON.parse(localStorage.getItem(key)))
        .find((entry) => entry.score?.note === '確認済み'),
    )
    assert(savedEntry)
    assert(!('chat' in savedEntry || 'title' in savedEntry))
    await row.locator('input[type=checkbox]').first().check()
    await click('評価を保存')
    assert.match(await row.innerText(), /100点・要改善/)
    await click('閉じる')
    for (let i = 0; i < 3; i++) {
      await page.goto('http://127.0.0.1:5177/?mock#/proposals/sample-history-' + i)
      await title.fill('手入力' + i)
      await click('価格相談')
      await page.getByText(/今回の予約額/).waitFor()
      await page.click('form button')
      await page.waitForSelector('form textarea')
      assert.equal(await title.inputValue(), '手入力' + i)
      await openEvaluation()
      const detail = await row.textContent()
      const [, before, after] = detail.match(/入力JSON (\d+) → (\d+)/)
      assert(Number(after) < Number(before))
      console.log('sample', i, before, after)
      assert.match(await panel.innerText(), /80%以上/)
      await click('閉じる')
    }
    await page.goBack()
    await page.fill('form textarea', '価格は？')
    await page.getByText(/本日の回数上限/).waitFor()
    await submit('価格は？')
    await page.getByText(/エラーコード：本日の回数上限/).waitFor()
    await title.fill('上限後の手動編集')
    await saved()
    await click('出力プレビュー')
    assert.match(await page.innerText('.proof'), /上限後の手動編集/)
    console.log(
      'PASS Phase 1 manual edits, save failure recovery, operation rollback and cross-tab conflicts',
    )
  } finally {
    await browser?.close()
    server.close()
  }
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
