const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const { DatabaseSync } = require('node:sqlite')
const { randomUUID } = require('node:crypto')
const { mkdtempSync } = require('node:fs')
const dir = mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'kn-test-'))
process.env.KIKAKU_DB = dir + '/test.sqlite'
process.env.MOCK_PORT = '5177'
;(async () => {
  const { server } = await import('../dev.mjs')
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const p = await browser.newPage()
    p.setDefaultTimeout(5000)
    p.on('pageerror', (e) => console.log(e.message))
    const base = 'http://127.0.0.1:5177'
    let uid
    const api = async (path, data) =>
      await p.request.post(base + '/api/' + path, {
        headers: { Origin: base },
        data: { company: 'publisher001', uid, ...data },
      })
    const selectCompany = async () => {
      await p.fill('[name=company]', 'publisher001')
      await p.click('form button')
    }
    const password = randomUUID()
    assert.equal((await api('save', {})).status(), 401)
    await p.route('**/ui.js', (route) => route.abort(), { times: 1 })
    await p.goto(base + '/?mock')
    await p.getByText(/企画ノートを開けません/).waitFor()
    await p.route('**/api/load', (route) => route.fulfill({ status: 503, json: {} }), { times: 1 })
    await p.reload()
    await p.getByRole('alert').filter({ hasText: '企画ノートを開けません' }).waitFor()
    await p.getByRole('button', { name: '再読み込み' }).click()
    await p.getByText('確認用ユーザーで入る').click()
    await p.waitForSelector('form textarea')
    await p.getByText('ログアウト', { exact: true }).click()
    await selectCompany()
    await p.getByText('別の会社でログイン').click()
    assert.equal(await p.inputValue('[name=company]'), '')
    await selectCompany()
    await p.fill('[name=display]', 'テスト編集者')
    await p.fill('[name=password]', password)
    await p.fill('[name=confirm]', randomUUID())
    await p.click('form button')
    await p.getByText('パスワードが一致しません。').waitFor()
    assert.equal(await p.inputValue('[name=display]'), 'テスト編集者')
    await p.fill('[name=confirm]', password)
    await p.click('form button')
    await p.fill('form textarea', '   ')
    await p.press('form textarea', 'Control+Enter')
    assert.equal(await p.locator('.home').count(), 1)
    await p.fill('form textarea', 'Excel')
    await p.locator('.budget-note').filter({ hasText: '今回の予約額' }).waitFor()
    await p.press('form textarea', 'Control+Enter')
    await p.waitForSelector('.paper')
    assert.equal(await p.evaluate(() => 'studioAccount' in window), false)
    await p.waitForSelector('form textarea')
    assert.equal(await p.textContent('.editor-field a'), 'テスト編集者')
    assert.equal(await p.getAttribute('.editor-field a', 'href'), '#/users/abe')
    const draftInput = await p.locator('form textarea').elementHandle()
    await p.fill('form textarea', '保存通知の間も保持する相談')
    await p.fill('[name=title]', '秘密のテスト企画')
    await p.getByText('版を保存', { exact: true }).click()
    await p.locator('#db-state').waitFor({ state: 'hidden' })
    assert(
      await draftInput.evaluate(
        (el) => el.isConnected && el.value === '保存通知の間も保持する相談',
      ),
    )
    const load = async () => await (await api('load', {})).json()
    const a = await load()
    assert.equal(a.operator, true)
    uid = a.uid
    const item = a.data.find((x) => x.title === '秘密のテスト企画')
    assert.equal(item.versions.at(-1).createdBy, 'abe')
    assert.equal((await api('save', { id: a.id, proposal: { ...item, rev: 0 } })).status(), 409)
    assert.equal((await api('setup', { id: 'b', password, name: 'B' })).status(), 409)
    await p.getByText('ログアウト', { exact: true }).click()
    await p.getByText('確認用ユーザーで入る').click()
    await p.waitForSelector('form textarea')
    const preview = await load()
    assert.equal(preview.id, 'preview')
    assert.equal(preview.manage, false)
    assert.notEqual(preview.company, a.company)
    assert.equal(
      preview.data.some((x) => x.title === '秘密のテスト企画'),
      false,
    )
    await p.getByText('ログアウト', { exact: true }).click()
    await p.getByText('確認用ユーザーで入る').click()
    await p.waitForSelector('form textarea')
    assert.equal((await load()).uid, preview.uid)
    await p.getByText('ログアウト', { exact: true }).click()
    await selectCompany()
    await p.waitForSelector('[name=password]')
    assert.equal(await p.locator('[name=confirm],[name=display]').count(), 0)
    assert.equal(await p.getAttribute('[name=password]', 'autocomplete'), 'current-password')
    assert.equal((await api('load', {})).status(), 401)
    assert.equal((await api('login', { id: 'abe', password: 'wrong' })).status(), 401)
    const db = new DatabaseSync(process.env.KIKAKU_DB)
    db.exec(
      "PRAGMA foreign_keys=ON; INSERT INTO users(uid,company,id,name,salt,hash) SELECT 'uid-b',company,'b','B',salt,hash FROM users WHERE id='abe'",
    )
    db.exec(
      "INSERT INTO user_departments VALUES('publisher001','uid-b','edit1'),('publisher001','uid-b','sales')",
    )
    db.exec(
      "INSERT INTO companies(code,name) VALUES('second','別会社'); INSERT INTO users(uid,company,id,name,salt,hash) SELECT 'uid-other','second','abe','別会社の人',salt,hash FROM users WHERE id='abe'",
    )
    assert.throws(() =>
      db.exec("INSERT INTO user_departments VALUES('publisher001','uid-other','edit1')"),
    )
    db.close()
    assert.equal((await api('login', { company: 'second', id: 'abe', password })).status(), 200)
    uid = 'uid-other'
    assert.deepEqual((await load()).data, [])
    assert.equal((await api('save', a)).status(), 401)
    assert.equal((await api('stages', { id: 'abe', user: 'b' })).status(), 404)
    assert.equal((await (await api('users', { id: 'abe' })).json()).users.length, 1)
    await api('logout', { id: 'abe' })
    assert.equal((await api('login', { id: 'b', password })).status(), 200)
    uid = 'uid-b'
    const shared = (await load()).data.find((x) => x.id === item.id)
    assert.equal(shared, undefined)
    assert.equal(
      (
        await api('save', { id: 'b', proposal: { ...item, creatorId: 'b', creatorUid: uid } })
      ).status(),
      403,
    )
    assert.equal(
      (await (await api('stages', { id: 'b', user: 'abe' })).json()).counts['ドラフト'],
      0,
    )
    assert.equal((await api('save', a)).status(), 401)
    assert.equal((await api('profile', { id: 'abe', name: '他人' })).status(), 401)
    assert.equal((await api('profile', { id: 'b', name: '  ' })).status(), 400)
    await api('logout', { id: 'b' })
    await p.fill('[name=id]', 'abe')
    await p.fill('[name=password]', password)
    await p.click('form button')
    await p.locator('nav').waitFor()
    assert.equal(await p.textContent('.nav-account>span'), '株式会社サンプル出版')
    assert.equal(await p.textContent('#my-profile'), 'テスト編集者')
    uid = a.uid
    await p.locator('[data-go="list"]').click()
    await p.getByText('秘密のテスト企画', { exact: true }).first().waitFor()
    await p.click('[data-go="sample-dialogue-20"]')
    await p.getByText('閲覧専用', { exact: true }).waitFor()
    assert.equal(await p.locator('form textarea').count(), 0)
    assert.equal(await p.locator('[name=title]').getAttribute('readonly'), '')
    assert(await p.locator('#rate').evaluate((input) => input.readOnly))
    assert.equal(
      await p
        .locator('.paper [data-rate]:enabled,.paper .add:enabled,.paper [data-remove]:enabled')
        .count(),
      0,
    )
    assert(await p.locator('.paper .compact-toggle').isEnabled())
    assert(await p.locator('select.stage').isDisabled())
    assert.equal(await p.getByText('削除', { exact: true }).count(), 0)
    assert.equal(await p.locator('.thread').count(), 0)
    assert.equal(
      (
        await api('save', {
          id: 'abe',
          proposal: {
            id: 'sample-dialogue-20',
            chat: [],
            stage: 'ドラフト',
            updated: 1,
            editorId: 'abe',
          },
        })
      ).status(),
      403,
    )
    await p.click('[data-go="list"]')
    const links = p.locator('tbody .editor-link')
    assert.equal(await links.count(), await p.locator('tbody tr').count())
    assert.deepEqual(new Set(await links.allTextContents()), new Set(['テスト編集者', 'B']))
    await p.locator('tbody .editor-link[href="#/users/b"]').first().click()
    await p.getByText('全4件', { exact: true }).waitFor()
    await p.getByText('第一編集部、営業部', { exact: true }).waitFor()
    assert.equal(await p.locator('main select').count(), 0)
    await p.getByText('B', { exact: true }).waitFor()
    await p.getByText('ユーザー一覧', { exact: true }).click()
    const members = p.locator('.members')
    await members.waitFor()
    assert.equal(
      await p.locator('.people .row small').innerText(),
      (await members.locator('a').count()) + '人',
    )
    assert.equal(await members.getByText('自分', { exact: true }).count(), 1)
    assert.equal(await members.locator('a[href="#/users/abe"] .push').innerText(), '自分')
    assert.equal(await members.locator('a[href="#/users/b"] .push').innerText(), '')
    await p.setViewportSize({ width: 390, height: 844 })
    assert(await members.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await members.locator('a[href="#/users/b"]').click()
    await p.setViewportSize({ width: 1280, height: 720 })
    await p.getByText('B', { exact: true }).waitFor()
    assert.equal(await p.locator('main input').count(), 0)
    assert.equal(await p.locator('main details').count(), 0)
    await p.click('#my-profile')
    await p.getByText('全7件', { exact: true }).waitFor()
    assert.deepEqual(await p.locator('.stage-chart b').allTextContents(), [
      '6件',
      '1件',
      '0件',
      '0件',
      '0件',
      '0件',
    ])
    assert.equal(await p.locator('.stage-chart i').count(), 6)
    assert.equal(await p.inputValue('#display-name'), 'テスト編集者')
    const saveName = p.getByRole('button', { name: '変更を保存' })
    for (const value of ['   ', ' テスト編集者 ']) {
      await p.fill('#display-name', value)
      assert(await saveName.isDisabled())
    }
    await p.fill('#display-name', ' 新しい名前 ')
    await p.route('**/api/profile', (route) => route.fulfill({ status: 503, json: {} }), {
      times: 1,
    })
    await saveName.click()
    await p.getByText(/保存できませんでした。入力内容/).waitFor()
    assert.equal(await p.inputValue('#display-name'), ' 新しい名前 ')
    assert.equal(await p.textContent('#my-profile'), 'テスト編集者')
    assert(await saveName.isEnabled())
    await p.click('main form button')
    await p.getByText('表示名を保存しました').waitFor()
    assert(await saveName.isDisabled())
    assert.equal(await p.inputValue('#display-name'), '新しい名前')
    assert.equal(await p.textContent('#my-profile'), '新しい名前')
    assert.equal((await load()).name, '新しい名前')
    assert.equal((await load()).data.find((x) => x.id === item.id).editor, 'テスト編集者')
    await p.click('[data-go="list"]')
    await p.getByText('秘密のテスト企画', { exact: true }).first().click()
    await p.getByRole('button', { name: '出力プレビュー', exact: true }).click()
    await p.locator('.proof').filter({ hasText: '新しい名前' }).waitFor()
    await p.getByText('編集に戻る', { exact: true }).click()
    await p.click('[data-go="new"]')
    await p.fill('form textarea', 'Excel')
    await p.click('form button')
    await p.waitForSelector('form textarea')
    assert.equal(await p.textContent('.editor-field a'), '新しい名前')
    await p.locator('.editor-field a').click()
    assert.equal(await p.inputValue('#display-name'), '新しい名前')
    console.log('PASS login, ownership, logout, version persistence, conflicts')
  } finally {
    await browser.close()
    server.close()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
