const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const { DatabaseSync } = require('node:sqlite')
const { randomUUID } = require('node:crypto')
const { mkdtempSync } = require('node:fs')
process.env.KIKAKU_DB =
  mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'kn-share-')) + '/test.sqlite'
process.env.MOCK_PORT = '5177'
;(async () => {
  const { server } = await import('../dev.mjs')
  const db = new DatabaseSync(process.env.KIKAKU_DB)
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const origin = 'http://127.0.0.1:5177',
      url = origin + '/?mock'
    const company = 'publisher001',
      password = randomUUID()
    const owner = await browser.newPage(),
      viewer = await browser.newPage()
    for (const p of [owner, viewer]) {
      p.setDefaultTimeout(6000)
      p.on('pageerror', (e) => console.error(e.message))
    }
    const api = async (page, path, data = {}, expected = 200) => {
      const res = await page.request.post(origin + '/api/' + path, {
        headers: { Origin: origin },
        data: { mode: 'mock', ...data },
      })
      assert.equal(res.status(), expected, path)
      return res.json()
    }
    await api(owner, 'setup', { company, id: 'abe', name: '立案者A', password })
    db.exec("INSERT INTO companies(code,name) VALUES('other','別会社')")
    for (const [uid, c] of [
      ['b', company],
      ['c', 'other'],
    ]) {
      db.prepare(
        'INSERT INTO users(uid,company,id,name,salt,hash) SELECT ?,?,?,?,salt,hash FROM users WHERE id=?',
      ).run(uid, c, uid, uid, 'abe')
    }
    const role = db.prepare("INSERT INTO grants VALUES('b',?)")
    role.run('viewer')
    await api(viewer, 'login', { company, id: 'b', password })
    const a = { uid: (await api(owner, 'load')).uid, id: 'abe' },
      b = { uid: 'b', id: 'b' }
    const id = randomUUID(),
      proposal = {
        id,
        updated: 1,
        stage: '会議提出',
        title: '秘密の下書き',
        chat: ['秘密の対話'],
        manual: { title: true },
        versions: ['公開初版', '差替版'].map((title) => ({
          values: { title, overview: '本文', chat: '秘密', financialPlan: '収支例' },
          pos: 1,
          label: '秘密',
          time: 1,
        })),
      }
    await api(owner, 'save', { ...a, proposal })
    const share = { ...a, proposal: id, number: 1, rev: 1, shareRev: 0 }
    await api(owner, 'share', { ...share, number: 3 }, 400)
    const read = async () => api(viewer, 'shared', { ...b, proposal: id })
    const counts = async () => (await api(viewer, 'stages', { ...b, user: 'abe' })).counts
    const click = (p, name) => p.getByRole('button', { name, exact: true }).click()
    await owner.goto(url + '#/proposals/' + id)
    await click(owner, '社内共有')
    const dialog = owner.getByRole('dialog', { name: '社内共有' })
    assert.equal(await dialog.getByLabel('共有する版').inputValue(), '2')
    assert.equal(await dialog.locator('section').getByText('差替版', { exact: true }).count(), 1)
    assert(!/秘密/.test(await dialog.locator('section').innerText()))
    await owner.locator('dialog.sharing select').selectOption('1')
    await owner.locator('dialog.sharing').getByText('公開初版', { exact: true }).waitFor()
    await click(owner, 'この版を共有')
    await owner.getByText('社内共有中・第1版').waitFor()
    await api(owner, 'share', share, 409)
    await api(owner, 'save', {
      ...a,
      proposal: { ...proposal, stage: '企画OK', rev: 1, updated: 2 },
    })
    assert.equal((await counts())['会議提出'], 1)
    for (const r of [
      'company_admin',
      'budget_admin',
      'department_head@edit1',
      'editor',
      'viewer',
    ]) {
      db.exec("DELETE FROM grants WHERE uid='b'")
      role.run(r)
      const { item } = await read()
      assert.equal(item.title, '公開初版')
      assert.equal(item.stage, '会議提出')
      assert.equal(item.editor, '立案者A')
      assert(!/秘密|差替版|versions|manual|chat|pos"/.test(JSON.stringify(item)))
      assert.deepEqual((await api(viewer, 'load')).data, [])
      await api(viewer, 'share', { ...share, ...b, number: null }, r === 'editor' ? 404 : 403)
      await api(viewer, 'save', { ...b, proposal }, 403)
    }
    await viewer.goto(url + '#/proposals')
    await viewer.getByText('公開初版', { exact: true }).waitFor()
    const search = viewer.locator('main input').first()
    await search.fill('秘密')
    assert.equal(await viewer.locator('tbody [data-go]').count(), 0)
    await search.fill('公開初版')
    await click(viewer, '公開初版')
    await viewer.getByText('収支例').waitFor()
    assert.equal(await viewer.locator('main form,main input,main textarea').count(), 0)
    assert(!/秘密|差替版/.test(await viewer.locator('main').innerText()))
    await click(viewer, '企画一覧へ')
    await click(viewer, '公開初版')
    await viewer.getByText('収支例').waitFor()
    assert.equal(viewer.url(), url + '#/shared/' + id)
    const foreign = await browser.newPage()
    await api(foreign, 'login', { company: 'other', id: 'c', password })
    await api(foreign, 'shared', { uid: 'c', id: 'c', proposal: id }, 404)
    await click(owner, '社内共有中・第1版')
    await click(owner, '共有版を更新')
    await dialog.getByText(/別の画面で更新されました/).waitFor()
    assert.equal((await read()).item.title, '公開初版')
    await owner.reload()
    await click(owner, '社内共有中・第1版')
    await click(owner, '共有版を更新')
    await owner.getByText('社内共有中・第2版').waitFor()
    await viewer.reload()
    await viewer.getByText('差替版', { exact: true }).waitFor()
    assert.equal((await counts())['企画OK'], 1)
    assert.equal((await counts())['会議提出'], 0)
    await click(owner, '社内共有中・第2版')
    owner.once('dialog', (d) => d.dismiss())
    await click(owner, '共有解除')
    assert.equal((await read()).item.title, '差替版')
    owner.once('dialog', (d) => d.accept())
    await click(owner, '共有解除')
    await owner.locator('dialog.sharing').waitFor({ state: 'detached' })
    await owner.getByRole('button', { name: '社内共有', exact: true }).waitFor()
    await viewer.reload()
    await viewer.getByText(/共有版を表示できません/).waitFor()
    assert.equal((await counts())['企画OK'], 0)
    await api(owner, 'share', { ...share, shareRev: 3, rev: 2 })
    await api(owner, 'save', { ...a, proposal: { ...proposal, rev: 2, deletedAt: 3 } })
    await api(viewer, 'shared', { ...b, proposal: id }, 404)
    await api(owner, 'save', { ...a, proposal: { ...proposal, rev: 3, deletedAt: null } })
    await api(viewer, 'shared', { ...b, proposal: id }, 404)
    db.exec("UPDATE grants SET role='editor' WHERE uid='b'")
    const editorProposal = { ...proposal, id: randomUUID() }
    await api(viewer, 'save', { ...b, proposal: editorProposal })
    const publish = { ...share, ...b, proposal: editorProposal.id }
    await api(viewer, 'share', publish)
    await api(owner, 'share', { ...publish, ...a, number: null, shareRev: 1 }, 404)
    assert.equal(
      (await api(owner, 'shared', { ...a, proposal: editorProposal.id })).item.title,
      '公開初版',
    )
    await api(viewer, 'share', { ...publish, number: 2, shareRev: 1 })
    await api(viewer, 'share', { ...publish, number: null, shareRev: 2 })
    await api(owner, 'shared', { ...a, proposal: editorProposal.id }, 404)
    console.log('PASS sharing, replacement, role isolation, revocation and restore')
  } finally {
    db.close()
    await browser.close()
    server.close()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
