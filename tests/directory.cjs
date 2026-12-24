const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const { randomUUID } = require('node:crypto')
process.env.KIKAKU_DB = ':memory:'
process.env.MOCK_PORT = '5177'
;(async () => {
  const { server } = await import('../dev.mjs')
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const p = await browser.newPage()
    p.setDefaultTimeout(7000)
    const base = 'http://127.0.0.1:5177'
    const password = randomUUID()
    const r = await p.request.post(base + '/api/setup', {
      headers: { Origin: base },
      data: { company: 'publisher001', id: 'abe', name: 'デモ', password },
    })
    assert.equal(r.status(), 200)
    await p.goto(base + '/?mock')
    const click = (text) => p.getByRole('button', { name: text, exact: true }).click()
    await click('組織管理')
    await p.locator('dialog select option').first().waitFor({ state: 'attached' })
    await click('架空の5人を入力')
    await click('内容を確認')
    await p.getByText(/新規 1部署、5人、所属5件/).waitFor()
    await p.getByLabel('登録CSV').fill('変更')
    assert.equal(await p.getByRole('button', { name: '一括登録を確定' }).count(), 0)
    await p.locator('dialog input[type=file]').setInputFiles({
      name: 'test.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        'department_code,department_name,login_id,display_name,role\nx,営業,a,山田,editor',
      ),
    })
    await click('内容を確認')
    await p.getByText(/新規 1部署、1人、所属1件/).waitFor()
    await p.locator('dialog summary').click()
    await p.getByPlaceholder('新しいID').fill('test')
    await p.getByPlaceholder('名称', { exact: true }).fill('新会社')
    await click('会社を追加')
    await p.locator('dialog option[value=test]').waitFor({ state: 'attached' })
    assert.equal(await p.getByRole('button', { name: '一括登録を確定' }).count(), 0)
    await p
      .getByLabel('登録CSV')
      .fill('department_code,department_name,login_id,display_name,role\nx,営業,a,山田,editor')
    await click('内容を確認')
    await click('一括登録を確定')
    await p.getByText('1人を登録しました').waitFor()
    assert.match(await p.locator('dialog.directory').innerText(), /無効.*山田/)
    await click('営業 (x)')
    await p.getByLabel('部署名', { exact: true }).fill('営業部')
    await click('部署名を保存')
    await p.getByText('営業部 (x)').waitFor()
    await click('編集')
    const member = p.getByRole('checkbox', { name: '営業部', exact: true })
    const head = p.getByRole('checkbox', { name: '営業部の部門長' })
    await head.check()
    await member.uncheck()
    assert(await head.isDisabled())
    assert(!(await head.isChecked()))
    await member.check()
    await p.getByLabel('表示名').fill('山田テスト')
    await p.getByLabel('メール', { exact: true }).fill('test@example.org')
    await p.getByLabel('架空ユーザーとして切替を許可').check()
    await p.getByLabel('有効', { exact: true }).check()
    await p.getByLabel('閲覧者', { exact: true }).check()
    await p.getByLabel('編集者', { exact: true }).uncheck()
    await click('設定を保存')
    await click('切替')
    await p.getByText('管理者に戻る').waitFor()
    assert.equal(await p.locator('#my-profile').innerText(), '山田テスト')
    assert.equal(await p.locator('[data-go=new]').count(), 0)
    assert.equal(await p.getByText('組織管理').count(), 0)
    await p.locator('tbody [data-go]').first().click()
    await p.getByText('閲覧専用').waitFor()
    for (const label of ['出力プレビュー', '複製', '変更履歴', '削除'])
      assert.equal(await p.getByRole('button', { name: label, exact: true }).count(), 0)
    await click('管理者に戻る')
    await p.getByText('組織管理').waitFor()
    const api = async (path, data = {}, status = 200) => {
      const response = await p.request.post(base + '/api/' + path, {
        headers: { Origin: base },
        data,
      })
      assert.equal(response.status(), status, path + ' ' + data.action)
      return response.json()
    }
    const owner = await api('load')
    const org = (action, body = {}, status) =>
      api('directory', { id: owner.id, uid: owner.uid, company: 'test', action, ...body }, status)
    const state = await org('list')
    const user = state.users[0]
    const update = {
      target: user.uid,
      departments: ['x'],
      name: user.name,
      email: user.email,
      enabled: true,
      demo: true,
    }
    await org('update', { ...update, rev: state.rev, roles: ['department_head@foreign'] }, 400)
    await org('update', { ...update, rev: state.rev, roles: ['platform_admin'] }, 400)
    await api('switch', { uid: owner.uid, id: owner.id, target: owner.uid }, 403)
    for (const role of ['company_admin', 'budget_admin', 'department_head@x', 'viewer', 'editor']) {
      const rev = (await org('list')).rev
      await org('update', { ...update, rev, roles: [role] })
      await api('switch', { uid: owner.uid, id: owner.id, target: user.uid })
      const me = await api('load')
      const auth = { id: me.id, uid: me.uid }
      assert.equal(me.operator, false)
      assert.equal(me.edit, role === 'editor')
      assert.equal(me.manage, role === 'company_admin')
      assert.equal(!!(await api('usage', auth)).company, role === 'budget_admin')
      await org('list', { ...auth, company: owner.company }, 403)
      await org('preview', auth, 403)
      if (me.manage) {
        await p.reload()
        await click('組織管理')
        await p.locator('dialog select option').first().waitFor({ state: 'attached' })
        assert.equal(await p.locator('dialog select option').count(), 1)
        assert.equal(await p.locator('dialog textarea').count(), 0)
        assert.equal(
          await p.getByRole('button', { name: '会社を追加', includeHidden: true }).count(),
          0,
        )
        await click('編集')
        assert(await p.getByRole('checkbox', { name: '有効', exact: true }).isDisabled())
        assert(await p.getByRole('checkbox', { name: '会社管理者' }).isDisabled())
        await click('閉じる')
        const own = await org('list', auth)
        assert.equal(own.companies.length, 1)
        await org('department', { ...auth, rev: own.rev, code: 'dev', name: '開発' })
      } else await org('list', auth, 403)
      if (!me.edit) {
        await api('save', auth, 403)
        await api('draft', auth, 403)
      } else {
        await api('save', {
          ...auth,
          proposal: { id: randomUUID(), title: '非公開', chat: [], stage: 'ドラフト', updated: 1 },
        })
      }
      await api('switch', { ...auth, target: null })
      assert.equal((await api('load')).uid, owner.uid)
    }
    const second = await browser.newContext()
    const other = (path, data) =>
      second.request.post(base + '/api/' + path, { headers: { Origin: base }, data })
    assert.equal(
      (await other('login', { company: owner.company, id: owner.id, password })).status(),
      200,
    )
    const switchData = { uid: owner.uid, id: owner.id, target: user.uid }
    assert.equal((await other('switch', switchData)).status(), 200)
    const last = await org('list')
    await org('update', {
      ...update,
      rev: last.rev,
      enabled: false,
      roles: ['editor', 'budget_admin'],
      departments: ['dev'],
    })
    assert.equal((await other('load', {})).status(), 401)
    await api('switch', switchData, 403)
    const disabled = await org('list')
    assert.deepEqual(disabled.users[0].departments, ['dev'])
    await org('update', { ...update, rev: disabled.rev, roles: ['editor', 'budget_admin'] })
    assert.equal((await other('load', {})).status(), 401)
    await api('switch', switchData)
    const combined = await api('load')
    assert(combined.budget && combined.edit && !combined.manage)
    assert.equal(combined.data[0].title, '非公開')
    await second.close()
  } finally {
    await browser.close()
    server.close()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
